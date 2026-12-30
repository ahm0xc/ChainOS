import { beforeAll, expect, spyOn, test } from "bun:test";

import type { RunEvent } from "~/lib/runs/types";

import "./test-database";

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { subscribeToRun } = await import("./events");
const { graphHash } = await import("./snapshots");
const { createStepRecorder, flushSteps } = await import("./step-recorder");

const projectId = uuidv7();
const workflowId = uuidv7();
const snapshotId = uuidv7();
const graph = { nodes: [], edges: [] };

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Test", email: `recorder-${userId}@example.com` });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Recorder", slug: `recorder-${userId}` });
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Recorder", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
});

async function createRun() {
  const id = uuidv7();
  await db.insert(schema.run).values({
    id,
    workflowId,
    projectId,
    snapshotId,
    trigger: "manual",
    triggerNodeId: "start",
    status: "running",
  });
  return id;
}

function stepOf(runId: string, seq: number) {
  const now = new Date();
  return {
    id: uuidv7(),
    runId,
    nodeId: `n${seq}`,
    seq,
    status: "success" as const,
    input: null,
    output: { seq },
    error: null,
    startedAt: now,
    finishedAt: now,
    approval: null,
    attempts: null,
  };
}

async function savedSeqs(runId: string) {
  const rows = await db
    .select({ seq: schema.runStep.seq })
    .from(schema.runStep)
    .where(eq(schema.runStep.runId, runId))
    .orderBy(schema.runStep.seq);
  return rows.map((row) => row.seq);
}

test("a step is shown at once and saved shortly after, without waiting for the run to end", async () => {
  const runId = await createRun();
  const recorder = createStepRecorder(runId);
  const events: RunEvent[] = [];
  const unsubscribe = subscribeToRun(runId, (event) => events.push(event));
  await recorder.record(stepOf(runId, 0), 10);
  expect(events).toHaveLength(1);
  expect(await savedSeqs(runId)).toEqual([]);
  await Bun.sleep(80);
  expect(await savedSeqs(runId)).toEqual([0]);
  unsubscribe();
  recorder.close();
});

test("whoever reads the steps of a running run sees all of them", async () => {
  const runId = await createRun();
  const recorder = createStepRecorder(runId);
  await recorder.record(stepOf(runId, 0), 10);
  await recorder.record(stepOf(runId, 1), 10);
  await flushSteps(runId);
  expect(await savedSeqs(runId)).toEqual([0, 1]);

  await recorder.record(stepOf(runId, 2), 10);
  const ending = recorder.saveWith(async (rows) => {
    await Bun.sleep(30);
    await db.insert(schema.runStep).values(rows);
  });
  await Promise.resolve();
  await flushSteps(runId);
  expect(await savedSeqs(runId)).toEqual([0, 1, 2]);
  await ending;
  recorder.close();
});

test("many steps are saved in few writes", async () => {
  const runId = await createRun();
  const recorder = createStepRecorder(runId);
  const insert = spyOn(db, "insert");
  for (let seq = 0; seq < 120; seq++) await recorder.record(stepOf(runId, seq), 10);
  await recorder.save();
  expect(insert.mock.calls.length).toBeLessThanOrEqual(10);
  insert.mockRestore();
  expect(await savedSeqs(runId)).toHaveLength(120);
  recorder.close();
});

test("steps that could not be saved with the end of the run are tried again", async () => {
  const runId = await createRun();
  const recorder = createStepRecorder(runId);
  await recorder.record(stepOf(runId, 0), 10);
  await expect(
    recorder.saveWith(() => Promise.reject(new Error("The disk is full."))),
  ).rejects.toThrow("The disk is full.");
  await recorder.save();
  expect(await savedSeqs(runId)).toEqual([0]);
  recorder.close();
});

test("a write that fails is reported instead of losing steps in silence", async () => {
  const recorder = createStepRecorder("no-such-run");
  await recorder.record(stepOf("no-such-run", 0), 10);
  await expect(recorder.save()).rejects.toThrow();
  await expect(recorder.record(stepOf("no-such-run", 1), 10)).rejects.toThrow();
  recorder.close();
});
