import { afterAll, beforeAll, expect, test } from "bun:test";

import "~/lib/runner/test-database";

import type { AssistantEvent } from "./types";

const { and, eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { sendDecision, sendMessage } = await import("./agent");
const { findConversation, loadRows, pruneConversations } = await import("./conversations");
const { toViews } = await import("./messages");
const { refundMessage, takeMessage } = await import("./usage");

type Reply = { text?: string; calls?: { name: string; arguments: Record<string, unknown> }[] };
type SentMessage = { role: string; content: string | null; tool_call_id?: string };

const userId = uuidv7();
const replies: Reply[] = [];
const requests: { messages: SentMessage[]; tools: unknown[] }[] = [];

function frame(delta: unknown) {
  return `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
}

const provider = Bun.serve({
  port: 0,
  async fetch(request) {
    requests.push((await request.json()) as (typeof requests)[number]);
    const reply = replies.shift();
    if (!reply) return new Response("no reply scripted", { status: 500 });
    const frames = [
      ...(reply.text ?? "").split(/(?<= )/).map((part) => frame({ content: part })),
      ...(reply.calls ?? []).flatMap((call, index) => {
        const text = JSON.stringify(call.arguments);
        return [
          frame({ tool_calls: [{ index, id: "same-id", function: { name: call.name } }] }),
          frame({ tool_calls: [{ index, function: { arguments: text.slice(0, 5) } }] }),
          frame({ tool_calls: [{ index, function: { arguments: text.slice(5) } }] }),
        ];
      }),
      "data: [DONE]\n\n",
    ];
    return new Response(frames.join(""), { headers: { "Content-Type": "text/event-stream" } });
  },
});

const config = {
  baseUrl: `http://localhost:${provider.port}/v1`,
  apiKey: "test-key",
  model: "test-model",
};

beforeAll(async () => {
  await applyMigrations();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Test", email: "assistant-agent@example.com" });
});

afterAll(() => provider.stop(true));

function collector() {
  const events: AssistantEvent[] = [];
  return { events, emit: (event: AssistantEvent) => void events.push(event) };
}

function conversationIdOf(events: AssistantEvent[]) {
  const started = events.find((event) => event.type === "conversation");
  if (started?.type !== "conversation") throw new Error("No conversation was started.");
  return started.id;
}

function lastCallOf(events: AssistantEvent[]) {
  return events.filter((event) => event.type === "tool_call").at(-1);
}

async function projectNamed(name: string) {
  const [found] = await db
    .select()
    .from(schema.project)
    .where(and(eq(schema.project.ownerId, userId), eq(schema.project.name, name)));
  return found ?? null;
}

test("a free tool runs at once and a risky one waits for approval", async () => {
  replies.push(
    {
      calls: [
        { name: "create_project", arguments: { name: "Keeper" } },
        { name: "create_project", arguments: { name: "Assistant test" } },
      ],
    },
    {
      text: "Made it. ",
      calls: [{ name: "trash_project", arguments: { project: "assistant-test" } }],
    },
    { text: "The project is in the trash." },
  );
  const first = collector();
  await sendMessage({
    userId,
    conversation: null,
    text: "Make a project called Assistant test, then trash it.",
    context: [{ kind: "workflow", id: "w1", label: "Orders" }],
    usage: { used: 1, limit: 10 },
    emit: first.emit,
    signal: new AbortController().signal,
    config,
  });

  const conversationId = conversationIdOf(first.events);
  const created = await projectNamed("Assistant test");
  expect(created?.deletedAt).toBeNull();
  expect(requests).toHaveLength(2);
  expect(requests[0]?.tools.length).toBeGreaterThan(20);
  expect(requests[0]?.messages.at(-1)?.content).toContain('Workflow "Orders" (id: w1)');
  expect(first.events.filter((event) => event.type === "tool_result")).toMatchObject([
    { status: "success", changed: true },
    { status: "success", changed: true },
  ]);
  const waiting = lastCallOf(first.events);
  expect(waiting).toMatchObject({
    call: { name: "trash_project", status: "pending", needsApproval: true },
  });
  if (waiting?.type !== "tool_call") throw new Error("Nothing waited for approval.");

  const second = collector();
  await sendDecision({
    userId,
    conversationId,
    decisions: { [waiting.call.id]: "approve" },
    emit: second.emit,
    signal: new AbortController().signal,
    config,
  });

  expect((await projectNamed("Assistant test"))?.deletedAt).not.toBeNull();
  expect(
    second.events
      .filter((event) => event.type === "text")
      .map((event) => event.delta)
      .join(""),
  ).toBe("The project is in the trash.");
  const sent = requests[2]?.messages ?? [];
  expect(sent.filter((message) => message.role === "tool")).toHaveLength(3);
  expect(new Set(sent.map((message) => message.tool_call_id).filter(Boolean)).size).toBe(3);

  const views = toViews(await loadRows(conversationId));
  expect(views.map((view) => view.role)).toEqual(["user", "assistant", "assistant", "assistant"]);
  expect((await findConversation(userId, conversationId))?.title).toBe(
    "Make a project called Assistant test, then trash it.",
  );
  expect(await findConversation(uuidv7(), conversationId)).toBeNull();
});

test("a denied action does not run, and its secret is not kept", async () => {
  replies.push(
    { calls: [{ name: "create_project", arguments: { name: "Secret test" } }] },
    {
      calls: [
        {
          name: "set_secret",
          arguments: { project: "secret-test", name: "API_KEY", value: "s3cret-value" },
        },
      ],
    },
    { text: "Understood, I left it alone." },
  );
  const first = collector();
  await sendMessage({
    userId,
    conversation: null,
    text: "Save my key",
    context: [],
    usage: { used: 2, limit: 10 },
    emit: first.emit,
    signal: new AbortController().signal,
    config,
  });
  const conversationId = conversationIdOf(first.events);
  const waiting = lastCallOf(first.events);
  if (waiting?.type !== "tool_call") throw new Error("Nothing waited for approval.");
  expect(JSON.stringify(first.events)).not.toContain("s3cret-value");

  const second = collector();
  await sendDecision({
    userId,
    conversationId,
    decisions: { [waiting.call.id]: "deny" },
    emit: second.emit,
    signal: new AbortController().signal,
    config,
  });

  expect(second.events).toContainEqual({
    type: "tool_result",
    id: waiting.call.id,
    status: "denied",
    changed: false,
  });
  const project = await projectNamed("Secret test");
  const secrets = await db
    .select()
    .from(schema.secret)
    .where(eq(schema.secret.projectId, project?.id ?? ""));
  expect(secrets).toHaveLength(0);
  expect(JSON.stringify(await loadRows(conversationId))).not.toContain("s3cret-value");
});

test("a new message turns down what was waiting", async () => {
  replies.push(
    { calls: [{ name: "trash_project", arguments: { project: "secret-test" } }] },
    { text: "Fine, nothing was trashed." },
  );
  const first = collector();
  await sendMessage({
    userId,
    conversation: null,
    text: "Trash the secret test project",
    context: [],
    usage: { used: 3, limit: 10 },
    emit: first.emit,
    signal: new AbortController().signal,
    config,
  });
  const conversation = await findConversation(userId, conversationIdOf(first.events));
  await sendMessage({
    userId,
    conversation,
    text: "Wait, do not",
    context: [],
    usage: { used: 4, limit: 10 },
    emit: collector().emit,
    signal: new AbortController().signal,
    config,
  });
  expect((await projectNamed("Secret test"))?.deletedAt).toBeNull();
  const views = toViews(await loadRows(conversation?.id ?? ""));
  expect(views[1]).toMatchObject({ toolCalls: [{ status: "denied" }] });
});

test("a tool group is sent only after the assistant loads it", async () => {
  const toolNames = (index: number) =>
    (requests.at(index)?.tools ?? []).map(
      (tool) => (tool as { function: { name: string } }).function.name,
    );
  requests.length = 0;
  replies.push(
    { calls: [{ name: "load_tools", arguments: { groups: ["testing"] } }] },
    { text: "Ready." },
    { text: "Still ready." },
  );
  const first = collector();
  await sendMessage({
    userId,
    conversation: null,
    text: "Test my node.",
    context: [],
    usage: { used: 1, limit: 10 },
    emit: first.emit,
    signal: new AbortController().signal,
    config,
  });
  expect(toolNames(0)).not.toContain("test_node");
  expect(toolNames(1)).toContain("test_node");
  expect(first.events.filter((event) => event.type === "tool_result")).toMatchObject([
    { status: "success", changed: false },
  ]);

  await sendMessage({
    userId,
    conversation: { id: conversationIdOf(first.events), title: "Test my node." },
    text: "And again.",
    context: [],
    usage: { used: 2, limit: 10 },
    emit: collector().emit,
    signal: new AbortController().signal,
    config,
  });
  expect(toolNames(2)).toContain("test_node");
  expect(toolNames(2)).not.toContain("import_template_file");
});

test("a provider failure is reported and the message is given back", async () => {
  await takeMessage(userId, 10);
  const before = await takeMessage(userId, 10);
  const { events, emit } = collector();
  const failed = sendMessage({
    userId,
    conversation: null,
    text: "Hello",
    context: [],
    usage: before.usage,
    emit,
    signal: new AbortController().signal,
    config,
  });
  await expect(failed).rejects.toThrow("The AI provider could not answer");
  expect(events.at(-1)).toEqual({
    type: "usage",
    usage: { used: before.usage.used - 1, limit: 10 },
  });
});

test("the daily limit stops the next message", async () => {
  const limited = uuidv7();
  await db
    .insert(schema.user)
    .values({ id: limited, name: "Limited", email: "assistant-limit@example.com" });
  expect(await takeMessage(limited, 2)).toEqual({ allowed: true, usage: { used: 1, limit: 2 } });
  expect(await takeMessage(limited, 2)).toEqual({ allowed: true, usage: { used: 2, limit: 2 } });
  expect(await takeMessage(limited, 2)).toEqual({ allowed: false, usage: { used: 2, limit: 2 } });
  await refundMessage(limited);
  expect((await takeMessage(limited, 2)).allowed).toBe(true);
  expect((await takeMessage(limited, null)).usage).toEqual({ used: 3, limit: null });
});

test("old conversations are cleared", async () => {
  const [{ total: before } = { total: 0 }] = await db
    .select({ total: db.$count(schema.assistantConversation) })
    .from(schema.user)
    .limit(1);
  expect(before).toBeGreaterThan(0);
  await pruneConversations(new Date(Date.now() + 60_000));
  expect(await db.$count(schema.assistantConversation)).toBe(0);
  expect(await db.$count(schema.assistantMessage)).toBe(0);
});
