import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphNode, WorkflowGraph } from "@repo/engine/graph";

import "~/lib/runner/test-database";

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { createWorkflow, getWorkflow, saveDraft } = await import("./service");
const { ensureTriggers } = await import("./triggers");

type Statement = { sql?: string } | string;

const userId = uuidv7();
const projectId = uuidv7();

function node(id: string, type: string): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config: {}, onError: "stop" };
}

function graphOf(...nodes: GraphNode[]): WorkflowGraph {
  return { nodes, edges: [] };
}

const webhook = (id: string) => node(id, "webhook_trigger");
const form = (id: string) => node(id, "form_trigger");

function isWrite(statement: Statement) {
  const text = typeof statement === "string" ? statement : (statement.sql ?? "");
  return /^\s*(insert|update|delete|replace)\b/i.test(text);
}

async function metered<Result>(work: () => Promise<Result>) {
  const client = db.$client;
  const { execute, batch, transaction } = client;
  const counts = { statements: 0, writes: 0 };
  const record = (statement: Statement) => {
    counts.statements++;
    if (isWrite(statement)) counts.writes++;
  };
  client.execute = ((statement: Statement, ...rest: unknown[]) => {
    record(statement);
    return (execute as (...args: unknown[]) => unknown).call(client, statement, ...rest);
  }) as typeof execute;
  client.batch = ((list: Statement[], ...rest: unknown[]) => {
    for (const statement of list) record(statement);
    return (batch as (...args: unknown[]) => unknown).call(client, list, ...rest);
  }) as typeof batch;
  client.transaction = ((...args: unknown[]) => {
    counts.statements++;
    counts.writes++;
    return (transaction as (...rest: unknown[]) => unknown).call(client, ...args);
  }) as typeof transaction;
  try {
    return { result: await work(), ...counts };
  } finally {
    Object.assign(client, { execute, batch, transaction });
  }
}

async function rowsOf(workflowId: string) {
  const rows = await db
    .select({
      nodeId: schema.workflowTrigger.nodeId,
      type: schema.workflowTrigger.type,
      token: schema.workflowTrigger.token,
    })
    .from(schema.workflowTrigger)
    .where(eq(schema.workflowTrigger.workflowId, workflowId));
  return sorted(rows);
}

function sorted<Row extends { nodeId: string }>(rows: Row[]) {
  return [...rows].sort((left, right) => left.nodeId.localeCompare(right.nodeId));
}

async function workflowWith(graph: WorkflowGraph) {
  const { id } = await createWorkflow(userId, { projectId, graph });
  return id;
}

beforeAll(async () => {
  await applyMigrations();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Triggers", email: `${userId}@example.com` });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Triggers", slug: `triggers-${userId}` });
});

describe("ensureTriggers", () => {
  test("a graph without URL triggers reads once and writes nothing", async () => {
    const workflowId = await workflowWith(graphOf(node("manual", "manual_trigger")));
    const measured = await metered(() =>
      ensureTriggers(workflowId, graphOf(node("manual", "manual_trigger"))),
    );
    expect(measured.result).toEqual([]);
    expect(measured).toMatchObject({ statements: 1, writes: 0 });
  });

  test("triggers that already exist are returned without a write", async () => {
    const graph = graphOf(webhook("hook"), form("form"));
    const workflowId = await workflowWith(graph);
    const before = await rowsOf(workflowId);
    expect(before.map((row) => [row.nodeId, row.type])).toEqual([
      ["form", "form"],
      ["hook", "webhook"],
    ]);

    const measured = await metered(() => ensureTriggers(workflowId, graph));
    expect(sorted(measured.result)).toEqual(before);
    expect(measured).toMatchObject({ statements: 1, writes: 0 });
  });

  test("a newly added URL trigger gets its row and the others keep their tokens", async () => {
    const workflowId = await workflowWith(graphOf(webhook("hook")));
    const [existing] = await rowsOf(workflowId);

    const measured = await metered(() =>
      ensureTriggers(workflowId, graphOf(webhook("hook"), form("form"))),
    );
    const after = await rowsOf(workflowId);
    expect(after.map((row) => [row.nodeId, row.type])).toEqual([
      ["form", "form"],
      ["hook", "webhook"],
    ]);
    expect(after[1]).toEqual(existing!);
    expect(after[0]!.token.length).toBeGreaterThan(0);
    expect(sorted(measured.result)).toEqual(after);
    expect(measured).toMatchObject({ statements: 3, writes: 1 });
  });

  test("a trigger removed from the graph keeps its row and is still returned", async () => {
    const workflowId = await workflowWith(graphOf(webhook("hook"), form("form")));
    const before = await rowsOf(workflowId);

    const measured = await metered(() => ensureTriggers(workflowId, graphOf(webhook("hook"))));
    expect(sorted(measured.result)).toEqual(before);
    expect(await rowsOf(workflowId)).toEqual(before);
    expect(measured).toMatchObject({ statements: 1, writes: 0 });
  });

  test("two saves adding the same trigger at once both succeed with one row", async () => {
    const workflowId = await workflowWith(graphOf());
    const graph = graphOf(webhook("hook"));
    const [first, second] = await Promise.all([
      ensureTriggers(workflowId, graph),
      ensureTriggers(workflowId, graph),
    ]);
    const rows = await rowsOf(workflowId);
    expect(rows).toHaveLength(1);
    expect(first).toEqual(rows);
    expect(second).toEqual(rows);
  });
});

describe("statement counts", () => {
  test("saveDraft on a workflow whose triggers already exist writes only the draft", async () => {
    const graph = graphOf(webhook("hook"), form("form"));
    const workflowId = await workflowWith(graph);
    const tokens = await rowsOf(workflowId);

    const measured = await metered(() => saveDraft(userId, { workflowId, graph, revision: 0 }));
    expect(measured.result.revision).toBe(1);
    expect(sorted(measured.result.triggers)).toEqual(tokens);
    expect(measured).toMatchObject({ statements: 3, writes: 1 });
  });

  test("saveDraft that adds a URL trigger creates its row", async () => {
    const workflowId = await workflowWith(graphOf(webhook("hook")));
    const graph = graphOf(webhook("hook"), form("form"));

    const measured = await metered(() => saveDraft(userId, { workflowId, graph, revision: 0 }));
    expect(sorted(measured.result.triggers).map((row) => row.nodeId)).toEqual(["form", "hook"]);
    expect(sorted(measured.result.triggers)).toEqual(await rowsOf(workflowId));
    expect(measured).toMatchObject({ statements: 5, writes: 2 });
  });

  test("getWorkflow reads the triggers without writing", async () => {
    const graph = graphOf(webhook("hook"), form("form"));
    const workflowId = await workflowWith(graph);
    const tokens = await rowsOf(workflowId);

    const measured = await metered(() => getWorkflow(userId, workflowId));
    expect(sorted(measured.result.triggers)).toEqual(tokens);
    expect(measured).toMatchObject({ statements: 5, writes: 0 });
  });
});
