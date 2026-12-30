import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphEdge, GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

import "./test-database";

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { cancelRun, enqueueRun } = await import("./queue");
const { handleResumeWebhook, resumeFormPageOf, submitResumeForm } = await import("./resume");
const { graphHash } = await import("./snapshots");
const { resumeDueWaits, resumeRun, runInfoOf } = await import("./waits");

const projectId = uuidv7();
let column = 0;

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: column++ * 100, y: 0 }, config, onError: "stop" };
}

function edge(source: string, target: string): GraphEdge {
  return { id: `${source}:${target}`, source, sourceHandle: "out", target };
}

function chain(nodes: GraphNode[]): WorkflowGraph {
  return {
    nodes,
    edges: nodes.slice(1).map((item, index) => edge(nodes[index]!.id, item.id)),
  };
}

async function createWorkflow(name: string, graph: WorkflowGraph) {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  await db.insert(schema.workflow).values({ id: workflowId, projectId, name, draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  await db
    .update(schema.workflow)
    .set({ publishedSnapshotId: snapshotId })
    .where(eq(schema.workflow.id, workflowId));
  return { workflowId, snapshotId };
}

async function start(target: { workflowId: string; snapshotId: string }, input: JsonValue = {}) {
  return enqueueRun({ ...target, projectId, trigger: "manual", triggerNodeId: "start", input });
}

async function runOf(runId: string) {
  const [row] = await db.select().from(schema.run).where(eq(schema.run.id, runId));
  if (!row) throw new Error("The run is missing.");
  return row;
}

async function settled(runId: string, status: string) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const row = await runOf(runId);
    if (row.status === status) return row;
    if (row.status === "error" && status !== "error") {
      throw new Error(`The run failed: ${row.error?.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`The run did not reach ${status}.`);
}

async function stepsOf(runId: string) {
  return db
    .select()
    .from(schema.runStep)
    .where(eq(schema.runStep.runId, runId))
    .orderBy(schema.runStep.seq);
}

async function checkpointOf(runId: string) {
  const [row] = await db
    .select()
    .from(schema.runCheckpoint)
    .where(eq(schema.runCheckpoint.runId, runId));
  return row ?? null;
}

async function childOf(parentRunId: string) {
  const [row] = await db.select().from(schema.run).where(eq(schema.run.parentRunId, parentRunId));
  if (!row) throw new Error("The called run is missing.");
  return row;
}

function resumeRequest(runId: string, method = "POST", body: JsonValue = { ok: true }) {
  return new Request(`${runInfoOf(runId).resumeUrl}?source=test`, {
    method,
    headers: { "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}

function tokenOf(runId: string) {
  return runInfoOf(runId).resumeUrl.split("/").pop()!;
}

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "test@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "test" });
});

describe("waiting runs", () => {
  test("a timed wait is saved and resumed once it is due", async () => {
    const target = await createWorkflow(
      "timed",
      chain([
        node("start", "manual_trigger"),
        node("count", "storage", { operation: "increment", key: "timed" }),
        node("pause", "wait", { amount: "2", unit: "hours" }),
        node("after", "set", { fields: [{ key: "hits", value: "{{ nodes.count }}" }] }),
      ]),
    );
    const runId = await start(target);
    const waiting = await settled(runId, "waiting");
    expect(waiting.waitUntil!.getTime()).toBeGreaterThan(Date.now() + 7_000_000);
    expect((await checkpointOf(runId))?.wait.kind).toBe("time");
    expect((await checkpointOf(runId))?.stateEncrypted).not.toContain("timed");
    expect((await resumeDueWaits()).resumed).toBe(0);

    await db
      .update(schema.run)
      .set({ waitUntil: new Date(Date.now() - 1000) })
      .where(eq(schema.run.id, runId));
    expect((await resumeDueWaits()).resumed).toBe(1);
    await settled(runId, "success");

    const steps = await stepsOf(runId);
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "count", "pause", "after"]);
    expect(steps[2]?.output).toMatchObject({ resumedBy: "time" });
    expect(steps[3]?.output).toEqual({ hits: 1 });
    expect(await checkpointOf(runId)).toBeNull();
  });

  test("a long retry wait is saved, survives in the database and tries the node again", async () => {
    const failing: GraphNode = {
      ...node("flaky", "code", { code: 'throw new Error("boom")' }),
      onError: "continue",
      retry: { maxTries: 2, waitMs: 2 * 60 * 60_000, backoff: "fixed", on: "any" },
    };
    const target = await createWorkflow(
      "retry",
      chain([node("start", "manual_trigger"), failing, node("after", "set", { fields: [] })]),
    );
    const runId = await start(target);
    const waiting = await settled(runId, "waiting");
    expect(waiting.waitUntil!.getTime()).toBeGreaterThan(Date.now() + 7_000_000);
    const checkpoint = await checkpointOf(runId);
    expect(checkpoint?.nodeId).toBe("flaky");
    expect(checkpoint?.wait).toMatchObject({
      kind: "retry",
      maxTries: 2,
      attempts: [{ error: "boom", waitMs: 7_200_000 }],
    });
    expect((await stepsOf(runId)).map((step) => step.nodeId)).toEqual(["start"]);

    await db
      .update(schema.run)
      .set({ waitUntil: new Date(Date.now() - 1000) })
      .where(eq(schema.run.id, runId));
    expect((await resumeDueWaits()).resumed).toBe(1);
    await settled(runId, "success");

    const steps = await stepsOf(runId);
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "flaky", "after"]);
    expect(steps[1]).toMatchObject({ status: "error", error: "boom (failed after 2 tries)" });
    expect(steps[1]?.attempts?.map((attempt) => attempt.error)).toEqual(["boom", "boom"]);
    expect(await checkpointOf(runId)).toBeNull();
  });

  test("a retry that cannot pause fails only its node, so On error still applies", async () => {
    const failing: GraphNode = {
      ...node("flaky", "code", { code: 'throw new Error("boom")' }),
      onError: "continue",
      retry: { maxTries: 3, waitMs: 2 * 60 * 60_000, backoff: "fixed", on: "any" },
    };
    const target = await createWorkflow(
      "retry-too-big",
      chain([
        node("start", "manual_trigger"),
        node("big", "code", { code: 'return "x".repeat(6 * 1024 * 1024)' }),
        failing,
        node("after", "set", { fields: [{ key: "seen", value: "{{ nodes.flaky.error }}" }] }),
      ]),
    );
    const runId = await start(target);
    const finished = await settled(runId, "success");
    expect(finished.error).toBeNull();
    expect(await checkpointOf(runId)).toBeNull();

    const steps = await stepsOf(runId);
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "big", "flaky", "after"]);
    expect(steps[2]).toMatchObject({ status: "error", error: "boom" });
    expect(steps[2]?.attempts).toEqual([
      expect.objectContaining({
        error: "boom",
        notRetried: expect.stringContaining(
          "Not retried, because the run could not pause for the next try. The run holds more than 5 MB",
        ),
      }),
    ]);
    expect(steps[3]?.output).toEqual({ seen: "boom" });
  });

  test("a webhook call resumes the run with the request", async () => {
    const target = await createWorkflow(
      "webhook",
      chain([
        node("start", "manual_trigger"),
        node("link", "set", { fields: [{ key: "url", value: "{{ run.resumeUrl }}" }] }),
        node("pause", "wait", { resume: "webhook", method: "POST" }),
        node("after", "set", { fields: [{ key: "ok", value: "{{ nodes.pause.body.ok }}" }] }),
      ]),
    );
    const runId = await start(target);
    await settled(runId, "waiting");
    expect((await stepsOf(runId))[1]?.output).toEqual({ url: runInfoOf(runId).resumeUrl });

    const forged = new Request(`http://localhost:5690/api/resume/${runId}.nope`, {
      method: "POST",
    });
    expect((await handleResumeWebhook(forged, `${runId}.nope`)).status).toBe(404);
    expect((await handleResumeWebhook(resumeRequest(runId, "GET"), tokenOf(runId))).status).toBe(
      405,
    );
    expect((await handleResumeWebhook(resumeRequest(runId), tokenOf(runId))).status).toBe(202);
    await settled(runId, "success");

    const steps = await stepsOf(runId);
    expect(steps[2]?.output).toMatchObject({
      resumedBy: "webhook",
      method: "POST",
      query: { source: "test" },
      body: { ok: true },
    });
    expect(steps[3]?.output).toEqual({ ok: true });
    expect((await handleResumeWebhook(resumeRequest(runId), tokenOf(runId))).status).toBe(409);
  });

  test("a link handed out for one wait cannot resume the next", async () => {
    const target = await createWorkflow(
      "two-approvals",
      chain([
        node("start", "manual_trigger"),
        node("first", "wait", { resume: "webhook" }),
        node("link", "set", { fields: [{ key: "url", value: "{{ run.resumeUrl }}" }] }),
        node("second", "wait", { resume: "webhook" }),
      ]),
    );
    const runId = await start(target);
    await settled(runId, "waiting");
    const firstToken = tokenOf(runId);
    expect((await handleResumeWebhook(resumeRequest(runId), firstToken)).status).toBe(202);
    for (let attempt = 0; attempt < 200; attempt++) {
      const row = await runOf(runId);
      if (row.status === "waiting" && (await checkpointOf(runId))?.nodeId === "second") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    expect((await handleResumeWebhook(resumeRequest(runId), firstToken)).status).toBe(409);
    expect(await resumeRun(runId, { resumedBy: "webhook" }, 0)).toBe(false);
    expect((await runOf(runId)).status).toBe("waiting");

    const sent = (await stepsOf(runId)).find((step) => step.nodeId === "link")?.output;
    const url = (sent as { url: string }).url;
    expect(url).not.toBe(runInfoOf(runId).resumeUrl);
    const response = await handleResumeWebhook(
      new Request(url, { method: "POST" }),
      url.split("/").pop()!,
    );
    expect(response.status).toBe(202);
    await settled(runId, "success");
  });

  test("waits reached side by side both take the link that was current then", async () => {
    const target = await createWorkflow("side-by-side", {
      nodes: [
        node("start", "manual_trigger"),
        node("left", "wait", { resume: "webhook" }),
        node("right", "wait", { resume: "webhook" }),
      ],
      edges: [edge("start", "left"), edge("start", "right")],
    });
    const runId = await start(target);
    await settled(runId, "waiting");
    const token = tokenOf(runId);
    const firstNode = (await checkpointOf(runId))?.nodeId;
    expect((await handleResumeWebhook(resumeRequest(runId), token)).status).toBe(202);
    for (let attempt = 0; attempt < 200; attempt++) {
      const row = await runOf(runId);
      if (row.status === "waiting" && (await checkpointOf(runId))?.nodeId !== firstNode) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect((await handleResumeWebhook(resumeRequest(runId), token)).status).toBe(202);
    await settled(runId, "success");
  });

  test("the resume request never carries the caller's credentials into the run", async () => {
    const target = await createWorkflow(
      "credentials",
      chain([node("start", "manual_trigger"), node("pause", "wait", { resume: "webhook" })]),
    );
    const runId = await start(target);
    await settled(runId, "waiting");
    const request = new Request(runInfoOf(runId).resumeUrl, {
      headers: {
        Cookie: "session=secret",
        Authorization: "Basic c2VjcmV0",
        "Proxy-Authorization": "Basic c2VjcmV0",
        "X-Kept": "yes",
      },
    });
    expect((await handleResumeWebhook(request, tokenOf(runId))).status).toBe(202);
    await settled(runId, "success");
    expect((await stepsOf(runId))[1]?.output).toMatchObject({ headers: { "x-kept": "yes" } });
    expect(JSON.stringify((await stepsOf(runId))[1]?.output)).not.toMatch(
      /cookie|authorization|c2VjcmV0/i,
    );
  });

  test("a form submission resumes the run with its values", async () => {
    const field = {
      id: "f1",
      label: "Answer",
      name: "answer",
      type: "text",
      required: true,
      placeholder: "",
      options: [],
    };
    const target = await createWorkflow(
      "form",
      chain([
        node("start", "manual_trigger"),
        node("pause", "wait", {
          resume: "form",
          title: "Approve {{ trigger.name }}",
          fields: [field],
        }),
      ]),
    );
    const runId = await start(target, { name: "the order" });
    await settled(runId, "waiting");
    const token = tokenOf(runId);

    expect((await resumeFormPageOf(token))?.title).toBe("Approve the order");
    const missing = await submitResumeForm(token, {});
    expect(missing.ok).toBe(false);
    expect((await submitResumeForm(token, { answer: "yes" })).ok).toBe(true);
    const finished = await settled(runId, "success");
    expect(finished.status).toBe("success");
    expect((await stepsOf(runId))[1]?.output).toMatchObject({ resumedBy: "form", answer: "yes" });
    expect(await resumeFormPageOf(token)).toBeNull();
  });

  test("a wait in a called workflow pauses the caller and hands back the result", async () => {
    const child = await createWorkflow(
      "child",
      chain([
        node("start", "manual_trigger"),
        node("pause", "wait", { resume: "webhook" }),
        node("result", "set", {
          fields: [{ key: "answer", value: "{{ nodes.pause.body.answer }}" }],
        }),
      ]),
    );
    const parent = await createWorkflow(
      "parent",
      chain([
        node("start", "manual_trigger"),
        node("call", "run_workflow", { workflowId: child.workflowId }),
        node("after", "set", { fields: [{ key: "got", value: "{{ nodes.call.answer }}" }] }),
      ]),
    );
    const runId = await start(parent);
    await settled(runId, "waiting");
    const childRun = await childOf(runId);
    expect(childRun.status).toBe("waiting");
    expect(await checkpointOf(runId)).toMatchObject({
      wait: { kind: "workflow", runId: childRun.id },
    });

    const response = await handleResumeWebhook(
      resumeRequest(childRun.id, "POST", { answer: 42 }),
      tokenOf(childRun.id),
    );
    expect(response.status).toBe(202);
    await settled(childRun.id, "success");
    await settled(runId, "success");
    const steps = await stepsOf(runId);
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "call", "after"]);
    expect(steps[2]?.output).toEqual({ got: 42 });
  });

  test("a caller that is waiting for something else still gets the called workflow's result", async () => {
    const child = await createWorkflow(
      "side-child",
      chain([
        node("start", "manual_trigger"),
        node("pause", "wait", { resume: "webhook" }),
        node("result", "set", {
          fields: [{ key: "answer", value: "{{ nodes.pause.body.answer }}" }],
        }),
      ]),
    );
    const parent = await createWorkflow("side-parent", {
      nodes: [
        node("start", "manual_trigger"),
        node("call", "run_workflow", { workflowId: child.workflowId }),
        node("hold", "wait", { resume: "webhook" }),
        node("after", "set", {
          fields: [
            { key: "got", value: "{{ nodes.call.answer }}" },
            { key: "held", value: "{{ nodes.hold.body.ok }}" },
          ],
        }),
      ],
      edges: [
        edge("start", "call"),
        edge("start", "hold"),
        edge("call", "after"),
        edge("hold", "after"),
      ],
    });
    const runId = await start(parent);
    await settled(runId, "waiting");
    const childRun = await childOf(runId);
    await handleResumeWebhook(
      resumeRequest(childRun.id, "POST", { answer: 42 }),
      tokenOf(childRun.id),
    );
    await settled(childRun.id, "success");

    for (let attempt = 0; attempt < 200; attempt++) {
      const row = await runOf(runId);
      const kind = (await checkpointOf(runId))?.wait.kind;
      if (row.status === "waiting" && kind === "webhook") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const response = await handleResumeWebhook(resumeRequest(runId), tokenOf(runId));
    expect(response.status).toBe(202);
    await settled(runId, "success");
    const steps = await stepsOf(runId);
    expect(steps.map((step) => step.nodeId).sort()).toEqual(["after", "call", "hold", "start"]);
    expect(steps.find((step) => step.nodeId === "after")?.output).toEqual({ got: 42, held: true });
    expect(
      await db.select().from(schema.run).where(eq(schema.run.parentRunId, runId)),
    ).toHaveLength(1);
    expect((await runOf(childRun.id)).outcomeEncrypted).toBeNull();
  });

  test("canceling a waiting caller cancels the workflow it called", async () => {
    const child = await createWorkflow(
      "cancel-child",
      chain([node("start", "manual_trigger"), node("pause", "wait", { resume: "webhook" })]),
    );
    const parent = await createWorkflow(
      "cancel-parent",
      chain([
        node("start", "manual_trigger"),
        node("call", "run_workflow", { workflowId: child.workflowId }),
      ]),
    );
    const runId = await start(parent);
    await settled(runId, "waiting");
    const childRun = await childOf(runId);

    await cancelRun(runId);
    expect((await runOf(runId)).status).toBe("canceled");
    expect((await runOf(childRun.id)).status).toBe("canceled");
    expect(await checkpointOf(runId)).toBeNull();
    expect(await checkpointOf(childRun.id)).toBeNull();
    expect(await resumeRun(childRun.id, { resumedBy: "manual" })).toBe(false);
  });

  test("a failure in a resumed called workflow fails the caller", async () => {
    const child = await createWorkflow(
      "failing-child",
      chain([
        node("start", "manual_trigger"),
        node("pause", "wait", { resume: "webhook" }),
        node("boom", "code", { code: "throw new Error('boom')" }),
      ]),
    );
    const parent = await createWorkflow(
      "failing-parent",
      chain([
        node("start", "manual_trigger"),
        node("call", "run_workflow", { workflowId: child.workflowId }),
      ]),
    );
    const runId = await start(parent);
    await settled(runId, "waiting");
    const childRun = await childOf(runId);
    await resumeRun(childRun.id, { resumedBy: "manual" });
    const failed = await settled(runId, "error");
    expect(failed.error?.message).toContain("failing-child failed");
    expect(failed.error?.message).toContain("boom");
  });
});
