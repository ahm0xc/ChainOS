import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import type { GraphEdge, GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

import "./test-database";

const { eq } = await import("drizzle-orm");
const { env } = await import("~/env");
const { decryptSecret, encryptSecret } = await import("~/lib/crypto");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const runs = await import("~/lib/runs/service");
const { enqueueRun } = await import("./queue");
const { graphHash } = await import("./snapshots");
const { resumeDueWaits } = await import("./waits");

type Reply = () => JsonValue;

const projectId = uuidv7();
const userId = uuidv7();
const strangerId = uuidv7();
const modelId = uuidv7();
const allowedPrivateNetwork = env.ALLOW_PRIVATE_NETWORK;

let server: ReturnType<typeof Bun.serve>;
let replies: Reply[] = [];
let chats: { messages: JsonValue[] }[] = [];
let sent: string[] = [];

function answer(text: string): Reply {
  return () => ({
    model: "test-model",
    choices: [{ finish_reason: "stop", message: { role: "assistant", content: text } }],
  });
}

function callSend(...recipients: string[]): Reply {
  return () => ({
    model: "test-model",
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          role: "assistant",
          content: null,
          tool_calls: recipients.map((to, index) => ({
            id: `call_${index}`,
            type: "function",
            function: { name: "send", arguments: JSON.stringify({ to }) },
          })),
        },
      },
    ],
  });
}

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function edge(source: string, target: string, sourceHandle = "out"): GraphEdge {
  return { id: `${source}:${sourceHandle}:${target}`, source, sourceHandle, target };
}

function approvalGraph(agentConfig: Record<string, JsonValue> = {}): WorkflowGraph {
  return {
    nodes: [
      node("start", "manual_trigger"),
      node("agent_1", "ai_agent.agent", {
        plugin: modelId,
        model: "test-model",
        prompt: "Send the report.",
        ...agentConfig,
      }),
      {
        ...node("send", "http_request", {
          url: `http://127.0.0.1:${server.port}/send`,
          method: "POST",
          query: [{ key: "to", value: '{{ fromAI("to", "Who to send it to") }}' }],
        }),
        needsApproval: true,
      },
      node("after", "set", { mode: "json", json: '{ "answer": "{{ nodes.agent_1.text }}" }' }),
    ],
    edges: [edge("start", "agent_1"), edge("agent_1", "send", "tools"), edge("agent_1", "after")],
  };
}

async function startRun(graph: WorkflowGraph) {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "approval", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  return enqueueRun({
    workflowId,
    snapshotId,
    projectId,
    trigger: "manual",
    triggerNodeId: "start",
    input: {},
  });
}

async function settled(runId: string, status: string) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const [row] = await db.select().from(schema.run).where(eq(schema.run.id, runId));
    if (row?.status === status) return row;
    if (row?.status === "error" && status !== "error") {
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

async function sendStepOf(runId: string) {
  return (await stepsOf(runId)).find((step) => step.nodeId === "send");
}

async function pausedRun(agentConfig: Record<string, JsonValue> = {}) {
  replies = [callSend("dana@example.com")];
  const runId = await startRun(approvalGraph(agentConfig));
  await settled(runId, "waiting");
  const wait = await runs.getRunWait(userId, runId);
  if (!wait?.approval) throw new Error("The run is not waiting for an approval.");
  return { runId, wait, approval: wait.approval };
}

beforeAll(async () => {
  Object.assign(env, { ALLOW_PRIVATE_NETWORK: "true" });
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/send") {
        sent.push(url.searchParams.get("to") ?? "");
        return Response.json({ delivered: true });
      }
      chats.push((await request.json()) as { messages: JsonValue[] });
      const reply = replies.shift();
      if (!reply) return Response.json({ error: { message: "No reply." } }, { status: 500 });
      return Response.json(reply());
    },
  });
  await applyMigrations();
  await db.insert(schema.user).values([
    { id: userId, name: "Dana Owner", email: "approvals@example.com" },
    { id: strangerId, name: "Stranger", email: "stranger@example.com" },
  ]);
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Approvals", slug: "approvals-test" });
  await db.insert(schema.installedPlugin).values({
    id: modelId,
    projectId,
    plugin: "ai_agent",
    type: "model",
    name: "Model",
    valuesEncrypted: encryptSecret(
      JSON.stringify({
        provider: "custom",
        baseUrl: `http://127.0.0.1:${server.port}/v1`,
        apiKey: "",
      }),
    ),
  });
});

afterAll(() => {
  Object.assign(env, { ALLOW_PRIVATE_NETWORK: allowedPrivateNetwork });
  server.stop(true);
});

beforeEach(() => {
  replies = [];
  chats = [];
  sent = [];
});

describe("tool approvals", () => {
  test("the run waits with the tool and its arguments, and the conversation is saved encrypted", async () => {
    const { runId, wait, approval } = await pausedRun();

    expect(sent).toEqual([]);
    expect(wait).toMatchObject({ kind: "approval", nodeId: "agent_1" });
    expect(approval).toMatchObject({
      tool: "send",
      nodeId: "send",
      args: { to: "dana@example.com" },
    });
    expect((await stepsOf(runId)).map((step) => step.nodeId)).toEqual(["start"]);

    const [checkpoint] = await db
      .select()
      .from(schema.runCheckpoint)
      .where(eq(schema.runCheckpoint.runId, runId));
    expect(checkpoint?.stateEncrypted).not.toContain("Send the report.");
    expect(decryptSecret(checkpoint!.stateEncrypted)).toContain("Send the report.");
  });

  test("approving runs the tool once and records who decided", async () => {
    const { runId, approval } = await pausedRun();

    replies = [answer("Sent.")];
    await runs.decideApproval(userId, runId, { decision: "approve", approvalId: approval.id });
    await settled(runId, "success");

    expect(sent).toEqual(["dana@example.com"]);
    expect(chats).toHaveLength(2);
    expect(chats[1]?.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "call_0" });
    const steps = await stepsOf(runId);
    expect(steps.map((step) => [step.nodeId, step.status]).sort()).toEqual([
      ["after", "success"],
      ["agent_1", "success"],
      ["send", "success"],
      ["start", "success"],
    ]);
    const sendStep = await sendStepOf(runId);
    expect(sendStep?.approval).toMatchObject({
      id: approval.id,
      decision: "approved",
      decidedBy: "Dana Owner",
      via: "app",
      reason: null,
    });
    expect(sendStep!.approval!.decidedAt).toBeGreaterThanOrEqual(approval.requestedAt);
    expect(steps[0]?.approval).toBeNull();
    expect(await runs.getRunWait(userId, runId)).toBeNull();
    await expect(
      runs.decideApproval(userId, runId, { decision: "approve", approvalId: approval.id }),
    ).rejects.toThrow("not waiting for an approval");
    expect(sent).toHaveLength(1);
  });

  test("rejecting skips the tool, tells the agent why and records it", async () => {
    const { runId, approval } = await pausedRun();

    replies = [answer("I did not send it.")];
    await runs.decideApproval(
      userId,
      runId,
      { decision: "reject", reason: " Wrong person ", approvalId: approval.id },
      "mcp",
    );
    await settled(runId, "success");

    expect(sent).toEqual([]);
    const message = "A person rejected this tool call, so it did not run. Reason: Wrong person";
    expect(chats[1]?.messages.at(-1)).toMatchObject({
      role: "tool",
      content: JSON.stringify({ error: message }),
    });
    expect(await sendStepOf(runId)).toMatchObject({
      nodeId: "send",
      status: "error",
      error: message,
      input: { to: "dana@example.com" },
      approval: {
        decision: "rejected",
        decidedBy: "Dana Owner",
        via: "mcp",
        reason: "Wrong person",
      },
    });
    const found = await runs.getRun(userId, runId);
    expect(found.steps.find((step) => step.nodeId === "send")?.approval).toMatchObject({
      decision: "rejected",
      via: "mcp",
    });
  });

  test("a plain resume, another user and an old request cannot decide", async () => {
    const { runId, approval } = await pausedRun();

    await expect(runs.resumeRunNow(userId, runId)).rejects.toThrow("Approve or reject it");
    await expect(
      runs.decideApproval(strangerId, runId, { decision: "approve", approvalId: approval.id }),
    ).rejects.toBeDefined();
    await expect(
      runs.decideApproval(userId, runId, { decision: "approve", approvalId: "old" }),
    ).rejects.toThrow("already answered");
    expect((await settled(runId, "waiting")).status).toBe("waiting");
    expect(sent).toEqual([]);
  });

  test("a second call asks again and an answer to the first request is refused", async () => {
    replies = [callSend("a@example.com", "b@example.com")];
    const runId = await startRun(approvalGraph());
    await settled(runId, "waiting");
    const first = (await runs.getRunWait(userId, runId))!.approval!;

    await runs.decideApproval(userId, runId, { decision: "approve", approvalId: first.id });
    for (let attempt = 0; attempt < 200 && sent.length === 0; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await settled(runId, "waiting");
    const second = (await runs.getRunWait(userId, runId))!.approval!;
    expect(second.id).not.toBe(first.id);
    expect(second.args).toEqual({ to: "b@example.com" });
    await expect(
      runs.decideApproval(userId, runId, { decision: "approve", approvalId: first.id }),
    ).rejects.toThrow("already answered");

    replies = [answer("One sent.")];
    await runs.decideApproval(userId, runId, { decision: "reject", approvalId: second.id });
    await settled(runId, "success");
    expect(sent).toEqual(["a@example.com"]);
    expect(chats).toHaveLength(2);
  });

  test("an approval nobody answers is rejected when its time is up", async () => {
    const { runId, wait } = await pausedRun({
      approvalLimitAmount: "1",
      approvalLimitUnit: "hours",
    });
    expect(wait.until).toBeGreaterThan(Date.now() + 3_500_000);
    expect(wait.until).toBeLessThanOrEqual(Date.now() + 3_600_000);

    replies = [answer("Nobody answered.")];
    await resumeDueWaits(new Date(Date.now() + 3_700_000));
    await settled(runId, "success");

    expect(sent).toEqual([]);
    expect(await sendStepOf(runId)).toMatchObject({
      nodeId: "send",
      status: "error",
      approval: { decision: "rejected", decidedBy: null, via: "timeout" },
    });
  });
});
