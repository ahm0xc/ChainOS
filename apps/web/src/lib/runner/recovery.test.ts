import { beforeAll, describe, expect, spyOn, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

import type { RunStatus } from "~/lib/db/schema";

import "./test-database";

const { eq, inArray } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { isFinished } = await import("~/lib/runs/types");
const { subscribeToRun } = await import("./events");
const { executeRun } = await import("./execute-run");
const { cancelRun, enqueueRun } = await import("./queue");
const { graphHash } = await import("./snapshots");
const { runnerState } = await import("./state");
const { encryptOutcome, resumeRun } = await import("./waits");
const { recover, startRunner } = await import("./worker");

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

async function createWorkflow(graph: WorkflowGraph) {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Recovery", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  await db
    .update(schema.workflow)
    .set({ publishedSnapshotId: snapshotId })
    .where(eq(schema.workflow.id, workflowId));
  return { workflowId, snapshotId };
}

function start(target: { workflowId: string; snapshotId: string }) {
  return enqueueRun({
    ...target,
    projectId,
    trigger: "manual",
    triggerNodeId: "start",
    input: {},
  });
}

async function runOf(runId: string) {
  const [row] = await db.select().from(schema.run).where(eq(schema.run.id, runId));
  if (!row) throw new Error("The run is missing.");
  return row;
}

async function until(runId: string, done: (status: RunStatus) => boolean) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const row = await runOf(runId);
    if (done(row.status)) return row;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("The run did not get there in time.");
}

async function pausedCaller() {
  const child = await createWorkflow(
    chain(node("start", "manual_trigger"), node("pause", "wait", { resume: "webhook" })),
  );
  const parent = await createWorkflow(
    chain(
      node("start", "manual_trigger"),
      node("call", "run_workflow", { workflowId: child.workflowId }),
    ),
  );
  const parentRunId = await start(parent);
  await until(parentRunId, (status) => status === "waiting");
  const [childRun] = await db
    .select()
    .from(schema.run)
    .where(eq(schema.run.parentRunId, parentRunId));
  return { parentRunId, childRunId: childRun!.id };
}

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Test", email: `recovery-${userId}@example.com` });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Recovery", slug: "recovery" });
});

describe("stopping a run", () => {
  test("a stop is never lost, whichever moment it arrives", async () => {
    const target = await createWorkflow(
      chain(
        node("start", "manual_trigger"),
        node("work", "code", {
          code: "const from = Date.now(); while (Date.now() - from < 60) {} return 1;",
        }),
      ),
    );
    const statuses: string[] = [];
    for (let delay = 0; delay < 60; delay++) {
      const runId = await start(target);
      for (let tick = 0; tick < delay; tick++) await Promise.resolve();
      await cancelRun(runId);
      statuses.push((await until(runId, (status) => isFinished(status))).status);
    }
    expect(new Set(statuses)).toEqual(new Set(["canceled"]));
    expect(runnerState.stopping.size).toBe(0);
    expect(runnerState.active.size).toBe(0);
  });
});

describe("pausing a run", () => {
  for (const [reason, expected] of [
    ["timeout", "waiting"],
    ["canceled", "canceled"],
  ] as const) {
    test(`a run told to end by ${reason} while its pause is saved is ${expected}`, async () => {
      const target = await createWorkflow(
        chain(node("start", "manual_trigger"), node("pause", "wait", { resume: "webhook" })),
      );
      const runId = await start(target);
      const isPaused = Promise.withResolvers<void>();
      const unsubscribe = subscribeToRun(runId, (event) => {
        if (event.type !== "status" || event.run.status !== "waiting") return;
        runnerState.active.get(runId)?.abort(reason);
        isPaused.resolve();
      });
      await isPaused.promise;
      while (runnerState.active.has(runId)) await new Promise((resolve) => setTimeout(resolve, 1));
      await new Promise((resolve) => setTimeout(resolve, 20));
      unsubscribe();
      expect((await runOf(runId)).status).toBe(expected);
      await cancelRun(runId);
    });
  }
});

describe("a part of a run that starts while the part before the pause is cleaning up", () => {
  async function runningRow() {
    const target = await createWorkflow(
      chain(node("start", "manual_trigger"), node("work", "code", { code: "return 1;" })),
    );
    const [row] = await db
      .insert(schema.run)
      .values({
        ...target,
        id: uuidv7(),
        projectId,
        trigger: "manual",
        triggerNodeId: "start",
        status: "running",
      })
      .returning();
    return row!;
  }

  test("is stopped by a stop that was sent to the part before it", async () => {
    const row = await runningRow();
    const earlier = new AbortController();
    runnerState.active.set(row.id, earlier);
    earlier.abort("canceled");
    await executeRun(row);
    expect((await runOf(row.id)).status).toBe("canceled");
    expect(runnerState.active.has(row.id)).toBe(false);
  });

  test("can still be stopped after the part before it has cleaned up", async () => {
    const row = await runningRow();
    const later = new AbortController();
    const finished = executeRun(row);
    runnerState.active.set(row.id, later);
    await finished;
    expect(runnerState.active.get(row.id)).toBe(later);
    runnerState.active.delete(row.id);
  });
});

describe("recovering after a restart", () => {
  test("a result that cannot be read does not keep other callers waiting", async () => {
    const callers = [await pausedCaller(), await pausedCaller(), await pausedCaller()];
    for (const [index, { childRunId }] of callers.entries()) {
      await db.delete(schema.runCheckpoint).where(eq(schema.runCheckpoint.runId, childRunId));
      await db
        .update(schema.run)
        .set({
          status: "success",
          finishedAt: new Date(),
          outcomeEncrypted:
            index === 1 ? "unreadable" : encryptOutcome({ output: index, error: null }),
        })
        .where(eq(schema.run.id, childRunId));
    }
    const logged = spyOn(console, "error").mockImplementation(() => undefined);

    await recover();

    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
    for (const index of [0, 2]) {
      const caller = await until(callers[index]!.parentRunId, (status) => isFinished(status));
      expect({ status: caller.status, error: caller.error }).toEqual({
        status: "success",
        error: null,
      });
    }
    await cancelRun(callers[1]!.parentRunId);
  });

  for (const [label, status, expected] of [
    ["finished", "success", "success"],
    ["failed", "error", "error"],
    ["was interrupted", "running", "error"],
  ] as const) {
    test(`a caller goes on when the workflow it called ${label} just before the restart`, async () => {
      const { parentRunId, childRunId } = await pausedCaller();
      await db.delete(schema.runCheckpoint).where(eq(schema.runCheckpoint.runId, childRunId));
      await db
        .update(schema.run)
        .set({
          status,
          finishedAt: status === "running" ? null : new Date(),
          outcomeEncrypted:
            status === "running"
              ? null
              : encryptOutcome({ output: 1, error: status === "error" ? "It broke." : null }),
        })
        .where(eq(schema.run.id, childRunId));

      await recover();

      const parent = await until(parentRunId, (current) => isFinished(current));
      expect(parent.status).toBe(expected);
    });
  }

  test("a caller stays paused while the workflow it called is still paused", async () => {
    const { parentRunId, childRunId } = await pausedCaller();
    await recover();
    const rows = await db
      .select({ status: schema.run.status })
      .from(schema.run)
      .where(inArray(schema.run.id, [parentRunId, childRunId]));
    expect(rows.map((row) => row.status)).toEqual(["waiting", "waiting"]);
    await resumeRun(childRunId, { resumedBy: "webhook" });
    expect((await until(parentRunId, (status) => isFinished(status))).status).toBe("success");
  });
});

test("a run that was queued when the server stopped starts once it is back", async () => {
  const target = await createWorkflow(chain(node("start", "manual_trigger")));
  const [row] = await db
    .insert(schema.run)
    .values({ ...target, id: uuidv7(), projectId, trigger: "manual", triggerNodeId: "start" })
    .returning();
  await runnerState.ready;
  runnerState.ready = null;

  startRunner();

  expect((await until(row!.id, (status) => isFinished(status))).status).toBe("success");
});

test("a run cut short by a restart does not keep the content of its files", async () => {
  const target = await createWorkflow(chain(node("start", "webhook_trigger")));
  const base64 = Buffer.from("file content").toString("base64");
  const stored = { name: "kept.bin", mimeType: "a/b", size: 3, id: "filesystem:p/r/f" };
  const [row] = await db
    .insert(schema.run)
    .values({
      ...target,
      id: uuidv7(),
      projectId,
      trigger: "webhook",
      triggerNodeId: "start",
      status: "running",
      input: {
        body: { note: "hello" },
        files: { doc: { name: "a.txt", mimeType: "text/plain", size: 12, base64 }, stored },
      },
    })
    .returning();

  await recover();

  const [saved] = await db.select().from(schema.run).where(eq(schema.run.id, row!.id));
  expect(saved?.status).toBe("error");
  expect(JSON.stringify(saved?.input)).not.toContain(base64);
  expect(saved?.input).toEqual({
    body: { note: "hello" },
    files: { doc: { name: "a.txt", mimeType: "text/plain", size: 12, id: "expired" }, stored },
  });
});
