import { beforeAll, expect, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

import "../runner/test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { encryptSecret } = await import("~/lib/crypto");
const { uuidv7 } = await import("~/lib/id");
const { createWorkflow, publishWorkflow, saveDraft } = await import("~/lib/workflows/service");
const { createTemplate, templateStateOf } = await import("./service");

const userId = uuidv7();
const projectId = uuidv7();
const publishFirst = "Publish this workflow first. Templates are made from the published version.";

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function graphOf(value: string): WorkflowGraph {
  return {
    nodes: [
      node("hook", "webhook_trigger"),
      node("step", "code", { code: `return { value: "${value}" }` }),
    ],
    edges: [{ id: "hook->step", source: "hook", sourceHandle: "out", target: "step" }],
  };
}

async function statementsOf<T>(work: () => Promise<T>) {
  const client = db.$client;
  const { execute, batch, transaction } = client;
  let statements = 0;
  client.execute = ((...args: Parameters<typeof execute>) => {
    statements++;
    return execute.apply(client, args);
  }) as typeof execute;
  client.batch = ((...args: Parameters<typeof batch>) => {
    statements++;
    return batch.apply(client, args);
  }) as typeof batch;
  client.transaction = ((...args: Parameters<typeof transaction>) => {
    statements++;
    return transaction.apply(client, args);
  }) as typeof transaction;
  try {
    const result = await work();
    return { result, statements };
  } finally {
    Object.assign(client, { execute, batch, transaction });
  }
}

async function workflowOf(name: string) {
  const created = await createWorkflow(userId, {
    projectId,
    name,
    graph: graphOf("one"),
  });
  return created.id;
}

beforeAll(async () => {
  await applyMigrations();
  await db.insert(schema.user).values({
    id: userId,
    name: "Template Owner",
    email: `${userId}@example.com`,
    emailVerified: true,
  });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Templates", slug: `templates-${projectId}` });
  await db.insert(schema.secret).values({
    id: uuidv7(),
    projectId,
    name: "API_KEY",
    valueEncrypted: encryptSecret("a-long-secret-value-1234567890"),
  });
  await db.insert(schema.installedPlugin).values({
    id: uuidv7(),
    projectId,
    plugin: "slack",
    type: "token",
    name: "Slack",
    valuesEncrypted: encryptSecret(JSON.stringify({ token: "another-secret-value-1234567890" })),
  });
});

test("an unpublished workflow reads its template state in two statements", async () => {
  const workflowId = await workflowOf("Unpublished");
  const { result, statements } = await statementsOf(() => templateStateOf(userId, workflowId));
  expect(result).toEqual({
    template: null,
    canCreate: false,
    canUpdate: false,
    blockedReason: publishFirst,
    preview: null,
  });
  expect(statements).toBe(2);
});

test("a published workflow without a template reads its state in five statements", async () => {
  const workflowId = await workflowOf("Published");
  await publishWorkflow(userId, workflowId);
  const { result, statements } = await statementsOf(() => templateStateOf(userId, workflowId));
  expect(result.template).toBeNull();
  expect(result.canCreate).toBe(true);
  expect(result.canUpdate).toBe(false);
  expect(result.blockedReason).toBeNull();
  expect(result.preview).toMatchObject({
    requirements: { plugins: [], secrets: [], nodeTypes: ["webhook_trigger", "code"] },
    leaks: [],
  });
  expect(statements).toBe(5);
});

test("a published workflow with a template reads its state in five statements", async () => {
  const workflowId = await workflowOf("Shared");
  await publishWorkflow(userId, workflowId);
  const created = await createTemplate(userId, { workflowId, summary: "Returns a value." });
  const matching = await statementsOf(() => templateStateOf(userId, workflowId));
  expect(matching.result.template).toMatchObject({
    id: created.id,
    name: "Shared",
    summary: "Returns a value.",
    latestVersion: 1,
    approvedVersion: null,
    detailsAwaitingReview: false,
  });
  expect(matching.result.canCreate).toBe(false);
  expect(matching.result.canUpdate).toBe(false);
  expect(matching.result.blockedReason).toBe(
    "This template already matches the published workflow.",
  );
  expect(matching.statements).toBe(5);

  await saveDraft(userId, { workflowId, revision: 0, graph: graphOf("two") });
  const edited = await templateStateOf(userId, workflowId);
  expect(edited.canUpdate).toBe(false);
  expect(edited.blockedReason).toBe(publishFirst);

  await publishWorkflow(userId, workflowId);
  const republished = await statementsOf(() => templateStateOf(userId, workflowId));
  expect(republished.result.canUpdate).toBe(true);
  expect(republished.result.blockedReason).toBeNull();
  expect(republished.result.template?.latestVersion).toBe(1);
  expect(republished.statements).toBe(5);
});

test("a secret value left in the published graph is reported as a leak", async () => {
  const created = await createWorkflow(userId, {
    projectId,
    name: "Leaky",
    graph: graphOf("a-long-secret-value-1234567890"),
  });
  await publishWorkflow(userId, created.id);
  const state = await templateStateOf(userId, created.id);
  expect(state.preview?.leaks.map((leak) => leak.kind)).toContain("secret-value");
});

test("an autosave costs three statements", async () => {
  const workflowId = await workflowOf("Autosaved");
  const { statements } = await statementsOf(() =>
    saveDraft(userId, { workflowId, revision: 0, graph: graphOf("two") }),
  );
  expect(statements).toBe(3);
});
