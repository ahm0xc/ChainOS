import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import type { WebhookParseResult } from "@repo/engine/plugins";
import { installedPluginField, nodeOf } from "@repo/engine/registry";
import { and, count, eq } from "drizzle-orm";

import { env } from "~/env";
import { isRunLimitError } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import { project, run, workflow, workflowSnapshot, workflowTrigger } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { installedValuesOf } from "~/lib/plugins/service";

import { finishHeldRequest, hasTestListener, holdRequest, takeTestListener } from "./held-requests";
import { activationStateOf } from "./plugin-webhooks";
import { enqueueRunWithId } from "./queue";
import { upsertSnapshot } from "./snapshots";

const holdTimeoutMs = 30_000;

export function reply(status: number, body: JsonValue, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers });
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
  if (contentType.includes("application/x-www-form-urlencoded")) {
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

export function responseOf(status: number, authored: Record<string, string>, body: JsonValue) {
  const headers = safeHeadersOf(authored);
  if (body === null || body === "") return new Response(null, { status, headers });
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
      nodeId: workflowTrigger.nodeId,
      activation: workflowTrigger.activation,
      workflowId: workflow.id,
      projectId: workflow.projectId,
      isActive: workflow.isActive,
      draftGraph: workflow.draftGraph,
      publishedSnapshotId: workflow.publishedSnapshotId,
      workflowDeletedAt: workflow.deletedAt,
      projectDeletedAt: project.deletedAt,
    })
    .from(workflowTrigger)
    .innerJoin(workflow, eq(workflow.id, workflowTrigger.workflowId))
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(eq(workflowTrigger.token, token));
  if (!found || found.workflowDeletedAt || found.projectDeletedAt) return notFound();

  let graph: WorkflowGraph = found.draftGraph;
  if (mode === "live") {
    if (!found.isActive || !found.publishedSnapshotId) return notFound();
    const [snapshot] = await db
      .select({ graph: workflowSnapshot.graph })
      .from(workflowSnapshot)
      .where(eq(workflowSnapshot.id, found.publishedSnapshotId));
    if (!snapshot) return notFound();
    graph = snapshot.graph;
  }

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
        headers: Object.fromEntries(request.headers.entries()),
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
    return responseOf(parsed.response.status, parsed.response.headers, parsed.response.body);
  }
  const payload: JsonValue = parsed.payload;

  const [queued] = await db
    .select({ total: count() })
    .from(run)
    .where(and(eq(run.workflowId, found.workflowId), eq(run.status, "queued")));
  if ((queued?.total ?? 0) >= env.MAX_QUEUED_RUNS_PER_WORKFLOW) {
    return reply(
      429,
      { error: "Too many runs are waiting for this workflow. Try again shortly." },
      { "Retry-After": "5" },
    );
  }

  const testListener = mode === "test" ? takeTestListener(token) : null;
  if (mode === "test" && !testListener) return notFound();

  const snapshotId =
    mode === "test"
      ? (await upsertSnapshot(found.workflowId, graph)).id
      : (found.publishedSnapshotId as string);

  const runId = uuidv7();
  const held = webhook.respondsLater?.(config) ? holdRequest(runId, holdTimeoutMs) : null;
  try {
    await enqueueRunWithId(runId, {
      workflowId: found.workflowId,
      projectId: found.projectId,
      snapshotId,
      trigger: "webhook",
      triggerNodeId: node.id,
      input: payload,
    });
  } catch (error) {
    if (!isRunLimitError(error)) throw error;
    finishHeldRequest(runId, "canceled");
    testListener?.("");
    return reply(429, { error: "This workflow has used all the runs its plan allows this month." });
  }
  testListener?.(runId);

  if (!held) {
    return parsed.response
      ? responseOf(parsed.response.status, parsed.response.headers, parsed.response.body)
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
}
