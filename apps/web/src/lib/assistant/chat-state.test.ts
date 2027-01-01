import { describe, expect, test } from "bun:test";

import { applyEvent, emptyChat, waitingCalls, withUserMessage } from "./chat-state";
import type { AssistantEvent, ToolCallView } from "./types";
import { viewingOf } from "./viewing";

function call(id: string, status: ToolCallView["status"], needsApproval: boolean): ToolCallView {
  return { id, name: "publish_workflow", title: "Publish", arguments: {}, status, needsApproval };
}

function play(events: AssistantEvent[]) {
  return events.reduce(applyEvent, withUserMessage(emptyChat, "Publish it", []));
}

describe("assistant chat state", () => {
  test("text and tool calls build up one assistant message", () => {
    const state = play([
      { type: "conversation", id: "c1", title: "Publish it" },
      { type: "assistant", id: "m1" },
      { type: "text", delta: "On " },
      { type: "text", delta: "it." },
      { type: "tool_call", call: call("t1", "running", false) },
      { type: "tool_result", id: "t1", status: "success", changed: true },
    ]);
    expect(state.conversationId).toBe("c1");
    expect(state.messages).toHaveLength(2);
    expect(state.messages[1]).toMatchObject({
      role: "assistant",
      content: "On it.",
      toolCalls: [{ id: "t1", status: "success" }],
    });
  });

  test("only calls that need approval wait for the user", () => {
    const state = play([
      { type: "assistant", id: "m1" },
      { type: "tool_call", call: call("t1", "pending", true) },
      { type: "tool_call", call: call("t2", "pending", false) },
    ]);
    expect(waitingCalls(state).map((waiting) => waiting.id)).toEqual(["t1"]);
  });

  test("a new message turns down whatever was waiting", () => {
    const waiting = play([
      { type: "assistant", id: "m1" },
      { type: "tool_call", call: call("t1", "pending", true) },
    ]);
    expect(waitingCalls(withUserMessage(waiting, "Never mind", []))).toEqual([]);
  });
});

describe("viewing context", () => {
  test("the editor gives its project and workflow", () => {
    expect(
      viewingOf([
        { params: {} },
        {
          params: { projectSlug: "shop", workflowId: "w1" },
          loaderData: { workflow: { name: "Orders", project: { name: "Shop", slug: "shop" } } },
        },
      ]),
    ).toEqual([
      { kind: "project", id: "shop", label: "Shop" },
      { kind: "workflow", id: "w1", label: "Orders" },
    ]);
  });

  test("a run page adds the run", () => {
    const items = viewingOf([
      {
        params: { projectSlug: "shop", workflowId: "w1", runId: "0199-abcdef123456" },
        loaderData: { workflowName: "Orders", projectSlug: "shop" },
      },
    ]);
    expect(items.map((item) => item.kind)).toEqual(["project", "workflow", "run"]);
    expect(items[2]?.label).toBe("Run ef123456");
  });

  test("pages with nothing open give no context", () => {
    expect(viewingOf([{ params: {} }, { params: {}, loaderData: [{ slug: "shop" }] }])).toEqual([]);
  });
});
