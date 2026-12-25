import { beforeAll, describe, expect, test } from "bun:test";

import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { installedPluginField, installOf } from "@repo/engine/registry";
import { eq } from "drizzle-orm";

import "./test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { encryptSecret } = await import("~/lib/crypto");
const { installedValuesOf } = await import("~/lib/plugins/service");
const { handleWebhook, inboundHeadersOf, responseOf } = await import("./webhook");
const { graphHash } = await import("./snapshots");
const { env } = await import("~/env");
const { createProjectStorage } = await import("./host");

const projectId = uuidv7();
const slackId = uuidv7();
const formsId = uuidv7();
const notionId = uuidv7();

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "webhook@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "webhook-test" });
  await db.insert(schema.installedPlugin).values({
    id: slackId,
    projectId,
    plugin: "slack",
    type: "bot",
    name: "Slack",
    valuesEncrypted: encryptSecret(JSON.stringify({ botToken: "xoxb-1" })),
  });
  await db.insert(schema.installedPlugin).values([
    {
      id: formsId,
      projectId,
      plugin: "forms",
      type: "account",
      name: "Forms",
      valuesEncrypted: encryptSecret(JSON.stringify({})),
    },
    {
      id: notionId,
      projectId,
      plugin: "notion",
      type: "webhook",
      name: "Notion",
      valuesEncrypted: encryptSecret(JSON.stringify({ verificationToken: "" })),
    },
  ]);
});

test("a trigger only reads an installed plugin of its own kind", async () => {
  const slackBot = installOf("slack", "bot");
  const slackWebhook = installOf("slack", "webhook");
  const githubToken = installOf("github", "token");
  expect(await installedValuesOf(projectId, slackBot, slackId)).toEqual({ botToken: "xoxb-1" });
  expect(await installedValuesOf(projectId, slackWebhook, slackId)).toBeNull();
  expect(await installedValuesOf(projectId, githubToken, slackId)).toBeNull();
  expect(await installedValuesOf(uuidv7(), slackBot, slackId)).toBeNull();
});

describe("webhook replies", () => {
  test("an HTML reply runs in an origin of its own", async () => {
    const reply = responseOf(200, { "Content-Type": "text/html" }, "<script>1</script>");
    const policy = reply.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("sandbox");
    expect(policy).not.toContain("allow-same-origin");
    expect(reply.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await reply.text()).toBe("<script>1</script>");
  });

  test("a workflow cannot loosen the policy or set cookies", () => {
    const { headers } = responseOf(
      200,
      {
        "content-security-policy": "default-src *",
        "Set-Cookie": "session=stolen",
        "Clear-Site-Data": '"cookies"',
        "X-Custom": "kept",
      },
      { ok: true },
    );
    expect(headers.get("content-security-policy")).toContain("sandbox allow-downloads");
    expect(headers.get("set-cookie")).toBeNull();
    expect(headers.get("clear-site-data")).toBeNull();
    expect(headers.get("x-custom")).toBe("kept");
  });
});

const credentials = {
  Cookie: "session=secret",
  Authorization: "Bearer secret",
  "Proxy-Authorization": "Basic secret",
  "X-Kept": "yes",
};

test("only a trigger that checks the caller sees Authorization, and none sees cookies", () => {
  const request = new Request("http://localhost:5690/api/hooks/x", { headers: credentials });
  expect(inboundHeadersOf(request)).toEqual({ "x-kept": "yes" });
  expect(inboundHeadersOf(request, true)).toEqual({
    authorization: "Bearer secret",
    "x-kept": "yes",
  });
});

test("a webhook run does not record the caller's credentials", async () => {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  const graph: WorkflowGraph = {
    nodes: [
      {
        id: "hook",
        type: "webhook_trigger",
        key: "hook",
        position: { x: 0, y: 0 },
        config: {},
        onError: "stop",
      },
    ],
    edges: [],
  };
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Hook", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  await db
    .update(schema.workflow)
    .set({ publishedSnapshotId: snapshotId, isActive: true })
    .where(eq(schema.workflow.id, workflowId));
  await db
    .insert(schema.workflowTrigger)
    .values({ id: uuidv7(), workflowId, nodeId: "hook", type: "webhook", token: "credentials" });

  const response = await handleWebhook(
    new Request("http://localhost:5690/api/hooks/credentials", { headers: credentials }),
    "credentials",
    "live",
  );
  expect(response.status).toBe(202);
  const [saved] = await db.select().from(schema.run).where(eq(schema.run.workflowId, workflowId));
  expect(saved?.input).toMatchObject({ headers: { "x-kept": "yes" } });
  expect(JSON.stringify(saved?.input)).not.toContain("secret");
});

async function publishedHook(token: string, type: string, config: Record<string, JsonValue> = {}) {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  const graph: WorkflowGraph = {
    nodes: [{ id: "hook", type, key: "hook", position: { x: 0, y: 0 }, config, onError: "stop" }],
    edges: [],
  };
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: token, draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  await db
    .update(schema.workflow)
    .set({ publishedSnapshotId: snapshotId, isActive: true })
    .where(eq(schema.workflow.id, workflowId));
  await db
    .insert(schema.workflowTrigger)
    .values({ id: uuidv7(), workflowId, nodeId: "hook", type: "webhook", token });
  return {
    async deliver(body: JsonValue) {
      const request = new Request(`http://localhost:5690/api/hooks/${token}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      return handleWebhook(request, token, "live");
    },
    runs: () => db.select().from(schema.run).where(eq(schema.run.workflowId, workflowId)),
  };
}

test("a repeated delivery is answered without a second run", async () => {
  const hook = await publishedHook("repeats", "forms.form_event", {
    [installedPluginField]: formsId,
  });
  const delivery = (messageId: string) => ({
    message: { messageId, attributes: { eventType: "RESPONSES" } },
  });

  expect((await hook.deliver(delivery("m1"))).status).toBe(202);
  const repeat = await hook.deliver(delivery("m1"));
  expect(repeat.status).toBe(200);
  expect(await repeat.json()).toEqual({ duplicate: true });
  expect((await hook.deliver(delivery("m2"))).status).toBe(202);
  expect(await hook.runs()).toHaveLength(2);
});

test("a delivery that started no run can be sent again", async () => {
  const hook = await publishedHook("released", "forms.form_event", {
    [installedPluginField]: formsId,
  });
  const delivery = { message: { messageId: "m1", attributes: { eventType: "RESPONSES" } } };
  const limit = env.MAX_QUEUED_RUNS_PER_WORKFLOW;
  Object.assign(env, { MAX_QUEUED_RUNS_PER_WORKFLOW: 0 });
  try {
    expect((await hook.deliver(delivery)).status).toBe(429);
  } finally {
    Object.assign(env, { MAX_QUEUED_RUNS_PER_WORKFLOW: limit });
  }
  expect((await hook.deliver(delivery)).status).toBe(202);
  expect(await hook.runs()).toHaveLength(1);
});

test("Notion's verification request saves the token and starts no run", async () => {
  const hook = await publishedHook("notion-verify", "notion.event", {
    [installedPluginField]: notionId,
  });
  const response = await hook.deliver({ verification_token: "secret_new" });
  expect(response.status).toBe(200);
  expect(await hook.runs()).toHaveLength(0);
  expect(await createProjectStorage(projectId).get("notion:verification-token")).toBe("secret_new");
});
