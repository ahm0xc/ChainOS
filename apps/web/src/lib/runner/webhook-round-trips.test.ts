import { beforeAll, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";

import type { GraphNode, WorkflowGraph } from "@repo/engine/graph";
import { eq } from "drizzle-orm";

import "./test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { handleWebhook } = await import("./webhook");
const { graphHash } = await import("./snapshots");

type Statement = string | { sql: string };
type Trip = { sql: string; bytes: number };
type Rows = { rows?: Record<string, unknown>[] };

const metered = new AsyncLocalStorage<Trip[]>();

function bytesOf(result: Rows) {
  let bytes = 0;
  for (const row of result.rows ?? []) {
    for (const value of Object.values(row)) {
      if (value !== null) bytes += Buffer.byteLength(String(value));
    }
  }
  return bytes;
}

const sqlOf = (statement: Statement) => (typeof statement === "string" ? statement : statement.sql);

// Other test files share this client, so only statements made inside a metered call are counted.
function meterDatabase() {
  const client = db.$client;
  const { execute, batch, transaction } = client;
  const call = (method: unknown, args: unknown[]) =>
    (method as (...rest: unknown[]) => Promise<unknown>).apply(client, args);
  client.execute = (async (...args: unknown[]) => {
    const result = (await call(execute, args)) as Rows;
    metered.getStore()?.push({ sql: sqlOf(args[0] as Statement), bytes: bytesOf(result) });
    return result;
  }) as typeof execute;
  client.batch = (async (...args: unknown[]) => {
    const results = (await call(batch, args)) as Rows[];
    metered.getStore()?.push({
      sql: (args[0] as Statement[]).map(sqlOf).join("; "),
      bytes: results.reduce((total, result) => total + bytesOf(result), 0),
    });
    return results;
  }) as typeof batch;
  client.transaction = (async (...args: unknown[]) => {
    metered.getStore()?.push({ sql: "transaction", bytes: 0 });
    return call(transaction, args);
  }) as typeof transaction;
}

function node(id: string, type: string, config: GraphNode["config"] = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

const graph: WorkflowGraph = {
  nodes: [
    node("hook", "webhook_trigger"),
    node("padding", "set", { text: "x".repeat(100 * 1024) }),
  ],
  edges: [],
};
const graphBytes = Buffer.byteLength(JSON.stringify(graph));
const workflowId = uuidv7();
const token = "round-trips";

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  const projectId = uuidv7();
  const snapshotId = uuidv7();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Test", email: "round-trips@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "round-trips-test" });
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
    .values({ id: uuidv7(), workflowId, nodeId: "hook", type: "webhook", token });
  meterDatabase();
});

test("a live webhook queues its run in three statements and never reads the draft", async () => {
  const trips: Trip[] = [];
  const response = await metered.run(trips, () =>
    handleWebhook(new Request(`http://localhost:5690/api/hooks/${token}`), token, "live"),
  );
  expect(response.status).toBe(202);

  const queuedAt = trips.findIndex((trip) => /insert into "?run"?\W/i.test(trip.sql));
  const untilQueued = trips.slice(0, queuedAt + 1);
  const bytes = untilQueued.reduce((total, trip) => total + trip.bytes, 0);
  console.log(`live webhook: statements=${untilQueued.length} bytes=${bytes} graph=${graphBytes}`);

  expect(queuedAt).toBeGreaterThan(-1);
  expect(untilQueued).toHaveLength(3);
  expect(untilQueued.some((trip) => trip.sql.includes("draft_graph"))).toBe(false);
  expect(bytes).toBeLessThan(graphBytes + 1024);
});
