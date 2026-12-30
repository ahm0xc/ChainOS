import { createPluginContext } from "@repo/engine";
import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import type { WebhookAccess, WebhookParseResult } from "@repo/engine/plugins";
import { installedPluginField, nodeOf } from "@repo/engine/registry";
import { getRequestIP } from "@tanstack/react-start/server";
import { and, eq, inArray } from "drizzle-orm";

import { env } from "~/env";
import { isRunLimitError } from "~/lib/billing/limits";
import { binaryDataConfig } from "~/lib/binary-data/config";
import { createRunFiles, deleteRunFiles } from "~/lib/binary-data/run-files";
import { decryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import { project, secret, workflow, workflowSnapshot, workflowTrigger } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { installedValuesOf } from "~/lib/plugins/service";

import { claimDelivery, releaseDelivery } from "./deliveries";
import { withoutFileData } from "./file-data";
import { finishHeldRequest, hasTestListener, holdRequest, takeTestListener } from "./held-requests";
import { createProjectStorage } from "./host";
import { engineLimits } from "./limits";
import { isUploadError } from "./multipart";
import { activationStateOf } from "./plugin-webhooks";
import { enqueueIfRoom, hasQueueRoom } from "./queue";
import { upsertSnapshot } from "./snapshots";
import {
  callerIpOf,
  checkCaller,
  corsHeadersOf,
  isAllowedIp,
  isBot,
  isSignedBy,
  preflightHeadersOf,
  secretNamesOf,
  signedStream,
  signerOf,
} from "./webhook-access";
import { carriesFiles, readWebhookBody } from "./webhook-body";

export { parseBody } from "./webhook-body";

export type WebhookOptions = { trustedProxies?: number; remoteAddress?: string };

const anyMethods = ["GET", "POST", "PUT", "PATCH", "DELETE"];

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
export function inboundHeadersOf(
  request: Request,
  keepAuthorization = false,
  alsoRemove: string[] = [],
) {
  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("proxy-authorization");
  if (!keepAuthorization) headers.delete("authorization");
  for (const name of alsoRemove) headers.delete(name);
  return Object.fromEntries(headers.entries());
}

// One answer for every failed check, so a caller cannot tell a wrong password from a missing one.
function unauthorized() {
  return reply(401, { error: "Unauthorized." });
}

function invalidSettings() {
  return reply(503, {
    error: "The settings of this webhook are not valid. Fix them in the workflow.",
  });
}

function forbidden() {
  return reply(403, { error: "Forbidden." });
}

function socketAddress() {
  try {
    return getRequestIP();
  } catch {
    return undefined;
  }
}

async function secretsFor(projectId: string, names: string[]) {
  const secrets: Record<string, string> = {};
  if (names.length === 0) return secrets;
  const rows = await db
    .select({ name: secret.name, valueEncrypted: secret.valueEncrypted })
    .from(secret)
    .where(and(eq(secret.projectId, projectId), inArray(secret.name, names)));
  for (const row of rows) {
    try {
      secrets[row.name] = decryptSecret(row.valueEncrypted);
    } catch {
      continue;
    }
  }
  return secrets;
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

function hasAuthoredReply(access: WebhookAccess) {
  const { status, headers, body } = access.response;
  return status !== null || body !== "" || Object.keys(headers).length > 0;
}

export async function handleWebhook(
  request: Request,
  token: string,
  mode: "live" | "test",
  options: WebhookOptions = {},
) {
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
  const parsedConfig = definition.config.safeParse(node.config);
  if (!parsedConfig.success) return invalidSettings();
  const config = parsedConfig.data;
  // Publishing checks the settings, but the test URL runs a draft that nothing has checked yet.
  if (webhook.access && definition.validate(node.config)) return invalidSettings();
  const method = webhook.method?.(config) ?? "ANY";
  const access = webhook.access?.(config) ?? null;
  const accepted = method === "ANY" ? anyMethods : [method];

  if (access && access.allowedIps.length > 0) {
    const address = callerIpOf(
      request,
      options.trustedProxies ?? env.TRUSTED_PROXY_COUNT,
      options.remoteAddress ?? socketAddress(),
    );
    if (!isAllowedIp(address, access.allowedIps)) return forbidden();
  }

  const cors = access ? corsHeadersOf(request, access.allowedOrigins) : {};
  if (request.method === "OPTIONS") {
    const isAllowedOrigin = "Access-Control-Allow-Origin" in cors;
    return new Response(null, {
      status: 204,
      headers: {
        Allow: [...accepted, "OPTIONS"].join(", "),
        ...cors,
        ...(isAllowedOrigin ? preflightHeadersOf(request, accepted) : {}),
      },
    });
  }

  const response = await admit(request, token, mode, {
    found: { ...found, graph },
    node,
    definition,
    webhook,
    config,
    access,
    accepted,
  });
  for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
  if (request.method !== "HEAD") return response;
  return new Response(null, { status: response.status, headers: response.headers });
}

type Admission = {
  found: {
    triggerId: string;
    activation: (typeof workflowTrigger.$inferSelect)["activation"];
    workflowId: string;
    projectId: string;
    publishedSnapshotId: string | null;
    graph: WorkflowGraph;
  };
  node: WorkflowGraph["nodes"][number];
  definition: NonNullable<ReturnType<typeof nodeOf>>;
  webhook: NonNullable<NonNullable<ReturnType<typeof nodeOf>>["trigger"]>["webhook"] & {};
  config: Record<string, unknown>;
  access: WebhookAccess | null;
  accepted: string[];
};

async function admit(
  request: Request,
  token: string,
  mode: "live" | "test",
  { found, node, definition, webhook, config, access, accepted }: Admission,
) {
  if (access?.ignoreBots && isBot(request)) return forbidden();

  if (!accepted.includes(request.method)) {
    const only = accepted.length === 1 ? accepted[0] : null;
    return reply(
      405,
      {
        error: only
          ? `This webhook only accepts ${only} requests.`
          : `This webhook does not accept ${request.method} requests.`,
      },
      { Allow: accepted.join(", ") },
    );
  }

  const auth = access?.auth ?? { type: "none" };
  const secrets =
    auth.type === "none" ? {} : await secretsFor(found.projectId, secretNamesOf(auth));
  const caller = checkCaller(request, auth, secrets);
  if (!caller.ok) return unauthorized();
  const signer = auth.type === "hmac" ? signerOf(auth, secrets) : null;
  if (auth.type === "hmac" && !signer) return unauthorized();

  const acceptFiles = access?.acceptFiles ?? false;
  // A request with files is turned away before they are stored when there is no room to run it.
  if (carriesFiles(request, acceptFiles) && !(await hasQueueRoom(found.workflowId))) {
    return queueFull();
  }

  const runId = uuidv7();
  const owner = { projectId: found.projectId, runId };
  let hasStoredFiles = false;
  let started = false;
  let dedupeKey: string | undefined;

  try {
    let received;
    try {
      received = await readWebhookBody(
        request,
        request.body && signer ? signedStream(request.body, signer) : request.body,
        {
          acceptFiles,
          limits: {
            textBytes: env.WEBHOOK_BODY_LIMIT_KB * 1024,
            fileBytes: binaryDataConfig().maxFileBytes,
          },
          store: createRunFiles(owner),
          onStored: () => {
            hasStoredFiles = true;
          },
        },
      );
    } catch (error) {
      if (isUploadError(error) && error.status < 500) {
        return reply(error.status, { error: error.message });
      }
      console.error(`Could not keep the files sent to webhook trigger ${found.triggerId}`, error);
      return reply(500, { error: "The files in the request could not be kept." });
    }
    if (received === null) {
      return reply(413, {
        error: `The request body is larger than ${env.WEBHOOK_BODY_LIMIT_KB} KB.`,
      });
    }
    if (auth.type === "hmac" && signer && !isSignedBy(request, auth, signer)) {
      return unauthorized();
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
          headers: inboundHeadersOf(
            request,
            Boolean(definition.install),
            auth.type === "header" ? [auth.name] : [],
          ),
          query: Object.fromEntries(url.searchParams.entries()),
          body: received.body,
          text: received.text,
          ...(received.files ? { files: received.files } : {}),
          ...(caller.claims === undefined ? {} : { claims: caller.claims }),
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

    dedupeKey = mode === "live" ? parsed.dedupeKey : undefined;
    if (dedupeKey && !(await claimDelivery(found.projectId, found.triggerId, dedupeKey))) {
      dedupeKey = undefined;
      return answer
        ? responseOf(answer.status, answer.headers, answer.body)
        : reply(200, { duplicate: true });
    }

    // A live request is admitted by enqueueIfRoom alone. A test request is checked here first,
    // so that a full queue does not use up the listener.
    if (mode === "test" && !(await hasQueueRoom(found.workflowId))) return queueFull();

    const testListener = mode === "test" ? takeTestListener(token) : null;
    if (mode === "test" && !testListener) return notFound();

    const snapshotId =
      mode === "test"
        ? (await upsertSnapshot(found.workflowId, found.graph)).id
        : (found.publishedSnapshotId as string);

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
      if (answer) return responseOf(answer.status, answer.headers, answer.body);
      if (access && hasAuthoredReply(access)) {
        return responseOf(
          access.response.status ?? 202,
          access.response.headers,
          access.response.body || { runId },
        );
      }
      return reply(202, { runId });
    }

    const outcome = await held;
    if (outcome.kind === "response") {
      return responseOf(outcome.response.status, outcome.response.headers, outcome.response.body);
    }
    if (outcome.kind === "timeout") {
      return reply(504, { error: "The workflow did not reply within 30 seconds.", runId });
    }
    if (access?.respond !== "finished") return reply(200, { runId, status: outcome.status });
    if (outcome.status === "success") {
      return responseOf(
        access.response.status ?? 200,
        access.response.headers,
        withoutFileData(outcome.output),
      );
    }
    return reply(outcome.status === "waiting" ? 202 : 500, { runId, status: outcome.status });
  } finally {
    // A delivery that started no run is forgotten, so that the sender's retry is not skipped.
    if (dedupeKey && !started) {
      await releaseDelivery(found.projectId, found.triggerId, dedupeKey);
    }
    if (hasStoredFiles && !started) {
      await deleteRunFiles(owner).catch((error: unknown) => {
        console.error(`Could not delete the files of the refused request ${runId}`, error);
      });
    }
  }
}
