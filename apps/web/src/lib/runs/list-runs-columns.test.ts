import { beforeAll, expect, test } from "bun:test";

import type { InStatement, ResultSet } from "@libsql/client";

import "~/lib/runner/test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { encryptOutcome } = await import("~/lib/runner/waits");
const { listRuns } = await import("./service");

const owner = `columns-${uuidv7()}`;
const seededRuns = 51;
const inputBytes = 50 * 1024;

beforeAll(async () => {
  await applyMigrations();
  const projectId = uuidv7();
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  const graph = { nodes: [], edges: [] };
  await db.insert(schema.user).values({ id: owner, name: owner, email: `${owner}@example.com` });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: owner, name: "Columns", slug: "columns" });
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Listed", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: "hash", graph });
  const outcome = {
    output: Array.from({ length: 20 }, (_, index) => ({
      id: index,
      email: `customer-${index}@example.com`,
      status: "synced",
    })),
    error: null,
  };
  for (let index = 0; index < seededRuns; index++) {
    await db.insert(schema.run).values({
      id: uuidv7(),
      workflowId,
      projectId,
      snapshotId,
      trigger: "webhook",
      triggerNodeId: "start",
      status: "success",
      startedAt: new Date(),
      finishedAt: new Date(),
      input: { method: "POST", headers: {}, query: {}, body: "x".repeat(inputBytes) },
      outcomeEncrypted: encryptOutcome(outcome),
    });
  }
});

function bytesOf(result: ResultSet) {
  let bytes = 0;
  for (const row of result.rows) {
    for (const value of Object.values(row)) {
      if (value === null) continue;
      bytes +=
        value instanceof ArrayBuffer ? value.byteLength : Buffer.byteLength(String(value), "utf8");
    }
  }
  return bytes;
}

async function recorded<T>(work: () => Promise<T>) {
  const client = db.$client;
  const execute = client.execute;
  const statements: { sql: string; bytes: number }[] = [];
  client.execute = (async (statement: InStatement | string, args?: unknown) => {
    const result = await (execute as (...rest: unknown[]) => Promise<ResultSet>)(statement, args);
    statements.push({
      sql: typeof statement === "string" ? statement : statement.sql,
      bytes: bytesOf(result),
    });
    return result;
  }) as typeof client.execute;
  try {
    return { value: await work(), statements };
  } finally {
    client.execute = execute;
  }
}

test("a page of runs does not read the input or the outcome of each run", async () => {
  const { value, statements } = await recorded(() => listRuns(owner, {}));
  const bytes = statements.reduce((sum, statement) => sum + statement.bytes, 0);
  expect(value.runs).toHaveLength(50);
  expect(value.nextCursor).toBe(value.runs.at(-1)!.id);

  const lists = statements.filter((statement) => statement.sql.includes('from "run"'));
  expect(lists).toHaveLength(1);
  const selected = lists[0]!.sql.slice(0, lists[0]!.sql.indexOf(' from "run"'));
  expect(selected).toContain('"run"."id"');
  expect(selected).not.toContain('"input"');
  expect(selected).not.toContain('"outcome_encrypted"');
  expect(bytes).toBeLessThan(seededRuns * 1024);
});
