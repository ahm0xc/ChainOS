import { beforeAll, expect, test } from "bun:test";

import type { SQL } from "drizzle-orm";

import "./test-database";

const { createClient } = await import("@libsql/client");
const { and, eq, sql } = await import("drizzle-orm");
const { drizzle } = await import("drizzle-orm/libsql");
const { env } = await import("~/env");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const { run } = await import("~/lib/db/schema");
const { runCountsSince } = await import("~/lib/overview/service");
const { newestRuns } = await import("~/lib/runs/service");
const { isUnfinished } = await import("~/lib/runs/unfinished");
const { pendingScheduleRun } = await import("./scheduler");
const { oldestQueued, oldestQueuedWithRoom } = await import("./worker");

beforeAll(async () => {
  await applyMigrations();
});

// An explain statement leaves its connection unable to write, so it gets a connection of its own.
async function planOf(query: SQL) {
  const client = createClient({ url: env.DATABASE_URL });
  try {
    const rows = await drizzle({ client }).all<{ detail: string }>(
      sql`explain query plan ${query}`,
    );
    return rows.map((row) => row.detail);
  } finally {
    client.close();
  }
}

test.each([
  ["self-hosted", oldestQueued],
  ["cloud", oldestQueuedWithRoom],
])("the %s worker finds its next run without reading finished runs", async (_name, query) => {
  const plan = await planOf(sql`select ${query}`);
  expect(plan.filter((step) => /^SCAN (run|r|running)\b/.test(step))).toEqual([]);
  expect(plan.some((step) => step.includes("run_unfinished_idx"))).toBe(true);
});

test("counting unfinished runs does not read finished ones", async () => {
  const query = db
    .select({ id: run.id })
    .from(run)
    .where(and(eq(run.workflowId, "x"), isUnfinished, eq(run.status, "queued")));
  const plan = await planOf(query.getSQL());
  expect(plan.join()).not.toContain("SCAN run");
});

test("a schedule looks for its pending run without reading finished runs", async () => {
  const plan = await planOf(pendingScheduleRun("x", "y").getSQL());
  expect(plan.join()).toContain("run_unfinished_idx");
  expect(plan.join()).not.toContain("run_workflow_idx");
  expect(plan.join()).not.toContain("SCAN run");
});

test.each([
  ["a workflow", { workflowId: "x" }, null, "run_workflow_idx"],
  ["a project", {}, "x", "run_project_idx"],
])("listing the runs of %s reads only those", async (_name, input, projectId, index) => {
  const plan = await planOf(newestRuns("user", input, projectId, 51).getSQL());
  expect(plan.join()).toContain(index);
  expect(plan.join()).not.toContain("SUBQUERY");
  expect(plan.join()).not.toContain("SCAN run");
});

test("deleting a snapshot does not read every run", async () => {
  const plan = await planOf(sql`select id from run where snapshot_id = 'x'`);
  expect(plan.join()).toContain("run_snapshot_idx");
});

test("counting the runs of the last day reads only the newest runs of each project", async () => {
  const plan = await planOf(runCountsSince("user", new Date()).getSQL());
  expect(plan.join()).toContain("run_project_idx (project_id=? AND id>?)");
  expect(plan.join()).not.toContain("SCAN run");
});
