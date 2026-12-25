import { beforeAll, expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";

import "./test-database";

const { eq } = await import("drizzle-orm");
const { env } = await import("~/env");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { enqueueIfRoom } = await import("./queue");
const { runnerState } = await import("./state");
const { graphHash } = await import("./snapshots");

const projectId = uuidv7();
const workflowId = uuidv7();
const snapshotId = uuidv7();

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "queue@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "queue-test" });
  const graph: WorkflowGraph = { nodes: [], edges: [] };
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Queue", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
});

test("requests arriving together cannot overfill the queue", async () => {
  const wasPumping = runnerState.pumping;
  runnerState.pumping = true;
  const limit = env.MAX_QUEUED_RUNS_PER_WORKFLOW;
  const rows = Array.from({ length: limit - 2 }, () => ({
    id: uuidv7(),
    workflowId,
    projectId,
    snapshotId,
    trigger: "webhook" as const,
    triggerNodeId: "start",
    input: null,
  }));
  for (let index = 0; index < rows.length; index += 100) {
    await db.insert(schema.run).values(rows.slice(index, index + 100));
  }
  const admitted = await Promise.all(
    Array.from({ length: 6 }, () =>
      enqueueIfRoom(uuidv7(), {
        workflowId,
        projectId,
        snapshotId,
        trigger: "webhook",
        triggerNodeId: "start",
        input: null,
      }),
    ),
  );
  await db.delete(schema.run).where(eq(schema.run.workflowId, workflowId));
  runnerState.pumping = wasPumping;
  expect(admitted.filter(Boolean)).toHaveLength(2);
});
