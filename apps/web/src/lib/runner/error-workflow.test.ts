import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

import type { RunStatus, RunTrigger } from "~/lib/db/schema";

import "./test-database";

const { and, eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { isFinished } = await import("~/lib/runs/types");
const { enqueueRun } = await import("./queue");
const { graphHash } = await import("./snapshots");
const { sendsErrorWorkflow } = await import("./error-workflow");

const projectId = uuidv7();

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function chain(...nodes: GraphNode[]): WorkflowGraph {
  return {
    nodes,
    edges: nodes.slice(1).map((target, index) => ({
      id: `${nodes[index]!.id}->${target.id}`,
      source: nodes[index]!.id,
      sourceHandle: "out",
      target: target.id,
    })),
  };
}

async function createWorkflow(name: string, graph: WorkflowGraph, publish = true) {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  await db.insert(schema.workflow).values({ id: workflowId, projectId, name, draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  if (publish) {
    await db
      .update(schema.workflow)
      .set({ publishedSnapshotId: snapshotId })
      .where(eq(schema.workflow.id, workflowId));
  }
  return { workflowId, snapshotId };
}

async function until(runId: string) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const [row] = await db.select().from(schema.run).where(eq(schema.run.id, runId));
    if (row && isFinished(row.status as RunStatus)) return row;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("The run did not finish in time.");
}

async function errorRunsOf(workflowId: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const rows = await db
      .select()
      .from(schema.run)
      .where(and(eq(schema.run.workflowId, workflowId), eq(schema.run.trigger, "error")));
    if (rows.length > 0) return rows;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return [];
}

async function failingWorkflow(errorWorkflowId: string | null, trigger: RunTrigger) {
  const failing = await createWorkflow(
    "Sync orders",
    chain(
      node("start", "manual_trigger"),
      node("boom", "stop_and_error", { message: "No orders" }),
    ),
  );
  await db
    .update(schema.workflow)
    .set({ errorWorkflowId })
    .where(eq(schema.workflow.id, failing.workflowId));
  const runId = await enqueueRun({
    ...failing,
    projectId,
    trigger,
    triggerNodeId: "start",
    input: {},
  });
  return { ...failing, run: await until(runId) };
}

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Test", email: `errors-${userId}@example.com` });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Errors", slug: "errors" });
});

describe("error workflows", () => {
  test("only top-level runs not started by hand send errors", () => {
    expect(sendsErrorWorkflow({ trigger: "schedule", parentRunId: null })).toBe(true);
    expect(sendsErrorWorkflow({ trigger: "webhook", parentRunId: null })).toBe(true);
    expect(sendsErrorWorkflow({ trigger: "manual", parentRunId: null })).toBe(false);
    expect(sendsErrorWorkflow({ trigger: "mcp", parentRunId: null })).toBe(false);
    expect(sendsErrorWorkflow({ trigger: "error", parentRunId: null })).toBe(false);
    expect(sendsErrorWorkflow({ trigger: "schedule", parentRunId: "parent" })).toBe(false);
  });

  test("a failed run starts the error workflow with what went wrong", async () => {
    const handler = await createWorkflow(
      "On failure",
      chain(node("caught", "error_trigger"), node("note", "set", { fields: [] })),
    );
    const failing = await failingWorkflow(handler.workflowId, "schedule");
    expect(failing.run.status).toBe("error");
    const [errorRun] = await errorRunsOf(handler.workflowId);
    expect(errorRun?.triggerNodeId).toBe("caught");
    expect(errorRun?.sourceRunId).toBe(failing.run.id);
    expect(errorRun?.input).toMatchObject({
      workflow: { id: failing.workflowId, name: "Sync orders" },
      run: {
        id: failing.run.id,
        trigger: "schedule",
        url: `http://localhost:5690/p/errors/${failing.workflowId}/runs/${failing.run.id}`,
      },
      error: { message: "No orders", nodeId: "boom", nodeKey: "boom", nodeType: "stop_and_error" },
    });
  });

  test("runs started by hand do not start the error workflow", async () => {
    const handler = await createWorkflow("Manual handler", chain(node("caught", "error_trigger")));
    await failingWorkflow(handler.workflowId, "manual");
    expect(await errorRunsOf(handler.workflowId)).toEqual([]);
  });

  test("an unpublished error workflow is skipped", async () => {
    const handler = await createWorkflow(
      "Draft handler",
      chain(node("caught", "error_trigger")),
      false,
    );
    const failing = await failingWorkflow(handler.workflowId, "webhook");
    expect(failing.run.status).toBe("error");
    expect(await errorRunsOf(handler.workflowId)).toEqual([]);
  });
});
