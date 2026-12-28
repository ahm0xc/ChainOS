import { createPluginContext } from "@repo/engine";
import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import type { WebhookParseResult } from "@repo/engine/plugins";
import { installedPluginField, nodeOf } from "@repo/engine/registry";
import { eq } from "drizzle-orm";

import { env } from "~/env";
import { isRunLimitError } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import { project, workflow, workflowSnapshot, workflowTrigger } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { installedValuesOf } from "~/lib/plugins/service";

import { claimDelivery, releaseDelivery } from "./deliveries";
import { finishHeldRequest, hasTestListener, holdRequest, takeTestListener } from "./held-requests";
import { createProjectStorage } from "./host";
import { engineLimits } from "./limits";
import { activationStateOf } from "./plugin-webhooks";
import { enqueueIfRoom, hasQueueRoom } from "./queue";
import { upsertSnapshot } from "./snapshots";

const holdTimeoutMs = 30_000;

export function reply(status: number, body: JsonValue, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers });
}

function queueFull() {
  return reply(
    429,
    { error: "Too many runs are waiting for this workflow. Try again shortly." },
    { "Retry-After": "5" },
  );
}

// These addresses are on the app's own origin, so a browser sends the session cookie of whoever
// opens one. Only a trigger with an installed plugin, which checks the caller, reads Authorization.
export function inboundHeadersOf(request: Request, keepAuthorization = false) {
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("proxy-authorization");
  if (!keepAuthorization) headers.delete("authorization");
  return Object.fromEntries(headers.entries());
}

function notFound() {
  return reply(404, { error: "No webhook is listening at this address." });
}

export async function readLimited(request: Request, limitBytes: number) {
  if (Number(request.headers.get("content-length") ?? 0) > limitBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limitBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export function parseBody(text: string, contentType: string): JsonValue {
  if (!text) return null;
  if (contentType.toLowerCase().includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

const blockedHeaders = [
  "set-cookie",
  "clear-site-data",
  "service-worker-allowed",
  "strict-transport-security",
];

const sandboxPolicy =
  "sandbox allow-downloads allow-forms allow-modals allow-popups allow-presentation allow-scripts allow-top-navigation-by-user-activation";

// These replies are written by workflows but served from the app's own address. The sandbox gives an
// HTML reply an origin of its own, so its scripts cannot act as whoever is signed in here.
function safeHeadersOf(headers: Record<string, string>) {
  const safe = new Headers(headers);
  for (const name of blockedHeaders) safe.delete(name);
  safe.append("Content-Security-Policy", sandboxPolicy);
  safe.set("X-Content-Type-Options", "nosniff");
  return safe;
}

const bodilessStatuses = new Set([204, 205, 304]);

export function responseOf(status: number, authored: Record<string, string>, body: JsonValue) {
  const headers = safeHeadersOf(authored);
  if (body === null || body === "" || bodilessStatuses.has(status)) {
    return new Response(null, { status, headers });
  }
  if (typeof body === "string") {
    if (!headers.has("content-type")) headers.set("Content-Type", "text/plain; charset=utf-8");
    return new Response(body, { status, headers });
  }
  return Response.json(body, { status, headers });
}

export async function handleWebhook(request: Request, token: string, mode: "live" | "test") {
  if (mode === "test" && !hasTestListener(token)) return notFound();

  const [found] = await db
    .select({
      triggerId: workflowTrigger.id,
      nodeId: workflowTrigger.nodeId,
      activation: workflowTrigger.activation,
      workflowId: workflow.id,
      projectId: workflow.projectId,
      isActive: workflow.isActive,
      graph: mode === "live" ? workflowSnapshot.graph : workflow.draftGraph,
      publishedSnapshotId: workflow.publishedSnapshotId,
      workflowDeletedAt: workflow.deletedAt,
      projectDeletedAt: project.deletedAt,
    })
    .from(workflowTrigger)
    .innerJoin(workflow, eq(workflow.id, workflowTrigger.workflowId))
    .innerJoin(project, eq(project.id, workflow.projectId))
    .leftJoin(workflowSnapshot, eq(workflowSnapshot.id, workflow.publishedSnapshotId))
    .where(eq(workflowTrigger.token, token));
  if (!found || found.workflowDeletedAt || found.projectDeletedAt) return notFound();
  if (mode === "live" && (!found.isActive || !found.publishedSnapshotId)) return notFound();
  const graph: WorkflowGraph | null = found.graph;
  if (!graph) return notFound();

  const node = graph.nodes.find((item) => item.id === found.nodeId);
  const definition = node ? nodeOf(node.type) : null;
  const webhook = definition?.trigger?.webhook;
  if (!node || !definition || !webhook) return notFound();
  const config = definition.config.parse(node.config);
  const method = webhook.method?.(config) ?? "ANY";

  if (method !== "ANY" && method !== request.method) {
    return reply(
      405,
      { error: `This webhook only accepts ${method} requests.` },
      { Allow: method },
    );
  }

  const text = await readLimited(request, env.WEBHOOK_BODY_LIMIT_KB * 1024);
  if (text === null) {
    return reply(413, {
      error: `The request body is larger than ${env.WEBHOOK_BODY_LIMIT_KB} KB.`,
    });
  }

  const url = new URL(request.url);
  let installed: Record<string, string> | null = null;
  if (definition.install) {
    const installedPluginId = String(node.config[installedPluginField] ?? "");
    installed = await installedValuesOf(found.projectId, definition.install, installedPluginId);
    if (!installed) {
      return reply(503, { error: "This webhook has no plugin. Choose one in the workflow." });
    }
  }
  let parsed: WebhookParseResult;
  try {
    parsed = await webhook.parse({
      request: {
        method: request.method,
        url: new URL(`${url.pathname}${url.search}`, env.BETTER_AUTH_URL).toString(),
        headers: inboundHeadersOf(request, Boolean(definition.install)),
        query: Object.fromEntries(url.searchParams.entries()),
        body: parseBody(text, request.headers.get("content-type") ?? ""),
        text,
      },
      config,
      installed,
      state: activationStateOf(found.activation),
    });
  } catch (error) {
    return reply(400, {
      error: error instanceof Error ? error.message : "The request was rejected.",
    });
  }
  if (!("payload" in parsed)) {
    if (parsed.store) {
      const { storage } = createPluginContext({
        plugin: definition.plugin,
        host: { storage: createProjectStorage(found.projectId) },
        limits: engineLimits(),
      });
      await storage.set(parsed.store.key, parsed.store.value);
    }
    return responseOf(parsed.response.status, parsed.response.headers, parsed.response.body);
  }
  const payload: JsonValue = parsed.payload;
  const answer = parsed.response;

  const dedupeKey = mode === "live" ? parsed.dedupeKey : undefined;
  if (dedupeKey && !(await claimDelivery(found.projectId, found.triggerId, dedupeKey))) {
    return answer
      ? responseOf(answer.status, answer.headers, answer.body)
      : reply(200, { duplicate: true });
  }

  let started = false;
  try {
    // A live request is admitted by enqueueIfRoom alone. A test request is checked here first,
    // so that a full queue does not use up the listener.
    if (mode === "test" && !(await hasQueueRoom(found.workflowId))) return queueFull();

    const testListener = mode === "test" ? takeTestListener(token) : null;
    if (mode === "test" && !testListener) return notFound();

    const snapshotId =
      mode === "test"
        ? (await upsertSnapshot(found.workflowId, graph)).id
        : (found.publishedSnapshotId as string);

    const runId = uuidv7();
    const held = webhook.respondsLater?.(config) ? holdRequest(runId, holdTimeoutMs) : null;
    try {
      started = await enqueueIfRoom(runId, {
        workflowId: found.workflowId,
        projectId: found.projectId,
        snapshotId,
        trigger: "webhook",
        triggerNodeId: node.id,
        input: payload,
      });
      if (!started) {
        finishHeldRequest(runId, "canceled");
        testListener?.("");
        return queueFull();
      }
    } catch (error) {
      if (!isRunLimitError(error)) throw error;
      finishHeldRequest(runId, "canceled");
      testListener?.("");
      return reply(429, {
        error: "This workflow has used all the runs its plan allows this month.",
      });
    }
    testListener?.(runId);

    if (!held) {
      return answer
        ? responseOf(answer.status, answer.headers, answer.body)
        : reply(202, { runId });
    }

    const outcome = await held;
    if (outcome.kind === "response") {
      return responseOf(outcome.response.status, outcome.response.headers, outcome.response.body);
    }
    if (outcome.kind === "timeout") {
      return reply(504, { error: "The workflow did not reply within 30 seconds.", runId });
    }
    return reply(200, { runId, status: outcome.status });
  } finally {
    // A delivery that started no run is forgotten, so that the sender's retry is not skipped.
    if (dedupeKey && !started) {
      await releaseDelivery(found.projectId, found.triggerId, dedupeKey);
    }
  }
}
