import { afterAll, beforeAll, expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";

import "./test-database";

const { and, eq, inArray, sql } = await import("drizzle-orm");
const { env } = await import("~/env");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { runDueSchedules } = await import("./scheduler");
const { graphHash } = await import("./snapshots");
const { runnerState } = await import("./state");

// Every test file shares one database. A clock this far back leaves the schedules of other files alone.
const now = new Date("2001-01-01T00:00:00Z");
const dueAt = new Date("2000-12-31T23:00:00Z");
const nextAt = new Date("2001-01-01T01:00:00Z");
const projectId = uuidv7();
const graph: WorkflowGraph = { nodes: [], edges: [] };
const wasPumping = runnerState.pumping;

async function createWorkflow(nodeIds = ["cron"]) {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Hourly", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  await db
    .update(schema.workflow)
    .set({ publishedSnapshotId: snapshotId, isActive: true })
    .where(eq(schema.workflow.id, workflowId));
  await db.insert(schema.workflowSchedule).values(
    nodeIds.map((nodeId) => ({
      id: uuidv7(),
      workflowId,
      nodeId,
      cron: "0 * * * *",
      timezone: "UTC",
      nextRunAt: dueAt,
    })),
  );
  return { workflowId, snapshotId };
}

function runsOf(workflowId: string) {
  return db.select().from(schema.run).where(eq(schema.run.workflowId, workflowId));
}

function schedulesOf(workflowId: string) {
  return db
    .select()
    .from(schema.workflowSchedule)
    .where(eq(schema.workflowSchedule.workflowId, workflowId));
}

async function addRun(
  target: { workflowId: string; snapshotId: string },
  values: Partial<typeof schema.run.$inferInsert>,
) {
  await db.insert(schema.run).values({
    id: uuidv7(),
    ...target,
    projectId,
    trigger: "schedule",
    triggerNodeId: "cron",
    input: null,
    ...values,
  });
}

beforeAll(async () => {
  runnerState.pumping = true;
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "scheduler@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "scheduler-test" });
});

afterAll(async () => {
  const workflows = db
    .select({ id: schema.workflow.id })
    .from(schema.workflow)
    .where(eq(schema.workflow.projectId, projectId));
  await db.delete(schema.run).where(eq(schema.run.projectId, projectId));
  await db
    .delete(schema.workflowSchedule)
    .where(inArray(schema.workflowSchedule.workflowId, workflows));
  runnerState.pumping = wasPumping;
});

test("schedules that are due together each start one run and move to their next slot", async () => {
  const workflows = [];
  for (let index = 0; index < 25; index++) workflows.push(await createWorkflow());

  expect(await runDueSchedules(now)).toEqual({ started: 25, more: false });
  for (const { workflowId } of workflows) {
    const runs = await runsOf(workflowId);
    expect(runs.map((row) => [row.trigger, row.triggerNodeId, row.status])).toEqual([
      ["schedule", "cron", "queued"],
    ]);
    const [schedule] = await schedulesOf(workflowId);
    expect(schedule?.nextRunAt).toEqual(nextAt);
    expect(schedule?.lastRunAt).toEqual(now);
  }
  expect(await runDueSchedules(now)).toEqual({ started: 0, more: false });
});

test("a schedule waits while its last run is unfinished", async () => {
  const queued = await createWorkflow();
  const running = await createWorkflow();
  const finished = await createWorkflow();
  const otherNode = await createWorkflow();
  const otherTrigger = await createWorkflow();
  await addRun(queued, {});
  await addRun(running, { status: "running" });
  await addRun(finished, { status: "canceled" });
  await addRun(otherNode, { triggerNodeId: "other" });
  await addRun(otherTrigger, { trigger: "webhook" });

  expect((await runDueSchedules(now)).started).toBe(3);
  expect(await runsOf(queued.workflowId)).toHaveLength(1);
  expect(await runsOf(running.workflowId)).toHaveLength(1);
  expect(await runsOf(finished.workflowId)).toHaveLength(2);
  expect(await runsOf(otherNode.workflowId)).toHaveLength(2);
  expect(await runsOf(otherTrigger.workflowId)).toHaveLength(2);
});

test("two schedules of one workflow cannot both take the last place in the queue", async () => {
  const target = await createWorkflow(["first", "second"]);
  const rows = Array.from({ length: env.MAX_QUEUED_RUNS_PER_WORKFLOW - 1 }, () => ({
    id: uuidv7(),
    ...target,
    projectId,
    trigger: "webhook" as const,
    triggerNodeId: "start",
    input: null,
  }));
  for (let index = 0; index < rows.length; index += 100) {
    await db.insert(schema.run).values(rows.slice(index, index + 100));
  }

  expect((await runDueSchedules(now)).started).toBe(1);
  expect(await runsOf(target.workflowId)).toHaveLength(env.MAX_QUEUED_RUNS_PER_WORKFLOW);
});

test("a schedule that fails does not take the run from the others claimed with it", async () => {
  const failing = await createWorkflow();
  const others = [];
  for (let index = 0; index < 14; index++) others.push(await createWorkflow());
  await db.run(
    sql`create trigger fail_schedule_run before insert on run when new.workflow_id = ${sql.raw(`'${failing.workflowId}'`)} begin select raise(abort, 'no room'); end`,
  );
  try {
    await expect(runDueSchedules(now)).rejects.toThrow();
  } finally {
    await db.run(sql`drop trigger fail_schedule_run`);
  }

  expect(await runsOf(failing.workflowId)).toHaveLength(0);
  let claimed = 0;
  for (const { workflowId } of others) {
    const [schedule] = await schedulesOf(workflowId);
    const isClaimed = schedule?.nextRunAt.getTime() === nextAt.getTime();
    if (isClaimed) claimed++;
    expect(await runsOf(workflowId)).toHaveLength(isClaimed ? 1 : 0);
  }
  expect(claimed).toBeGreaterThan(0);

  const [left] = await db
    .select({ total: sql<number>`count(*)` })
    .from(schema.workflowSchedule)
    .where(
      and(
        eq(schema.workflowSchedule.nextRunAt, dueAt),
        inArray(
          schema.workflowSchedule.workflowId,
          others.map((other) => other.workflowId),
        ),
      ),
    );
  expect((await runDueSchedules(now)).started).toBe(left?.total ?? 0);
});
