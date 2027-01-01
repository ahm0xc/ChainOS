import { describe, expect, test } from "bun:test";

import { stepsSummary, toTurns } from "./turns";
import type { AssistantTurn } from "./turns";
import type { MessageView, ToolCallView } from "./types";

function call(id: string, status: ToolCallView["status"], needsApproval = false): ToolCallView {
  return { id, name: "list_runs", title: `Call ${id}`, arguments: {}, status, needsApproval };
}

function user(id: string): MessageView {
  return { id, role: "user", content: "Hi", context: [] };
}

function assistant(id: string, content: string, toolCalls: ToolCallView[] = []): MessageView {
  return { id, role: "assistant", content, toolCalls };
}

function lastTurn(messages: MessageView[]): AssistantTurn {
  const turn = toTurns(messages).at(-1);
  if (turn?.role !== "assistant") throw new Error("Expected an assistant turn");
  return turn;
}

describe("assistant turns", () => {
  test("the messages between two user messages make one turn", () => {
    const turns = toTurns([
      user("u1"),
      assistant("m1", "Looking.", [call("t1", "success")]),
      assistant("m2", "", [call("t2", "success")]),
      assistant("m3", "All good."),
      user("u2"),
      assistant("m4", "Bye."),
    ]);
    expect(turns.map((turn) => turn.id)).toEqual(["u1", "m1", "u2", "m4"]);
    expect(turns[1]).toMatchObject({
      steps: [
        { id: "m1", content: "Looking.", calls: [{ id: "t1" }] },
        { id: "m2", content: "", calls: [{ id: "t2" }] },
      ],
      answer: "All good.",
    });
  });

  test("a plain answer has no steps", () => {
    expect(lastTurn([user("u1"), assistant("m1", "Hello.")])).toMatchObject({
      steps: [],
      answer: "Hello.",
    });
  });

  test("a call that needs approval stays out of the steps, with the text beside it", () => {
    const turn = lastTurn([
      user("u1"),
      assistant("m1", "Checking.", [call("t1", "success")]),
      assistant("m2", "I will publish it.", [call("t2", "success"), call("t3", "pending", true)]),
    ]);
    expect(turn.waiting.map((waiting) => waiting.id)).toEqual(["t3"]);
    expect(turn.steps.flatMap((step) => step.calls).map((step) => step.id)).toEqual(["t1", "t2"]);
    expect(turn.answer).toBe("I will publish it.");
    expect(stepsSummary(turn, false).label).toBe("Paused after 2 steps");
  });

  test("a waiting call is found anywhere in the turn", () => {
    const turn = lastTurn([
      assistant("m1", "", [call("t1", "pending", true)]),
      assistant("m2", "", [call("t2", "running")]),
    ]);
    expect(turn.waiting.map((waiting) => waiting.id)).toEqual(["t1"]);
  });

  test("a turn with only a waiting call has no steps", () => {
    const turn = lastTurn([assistant("m1", "Ready.", [call("t1", "pending", true)])]);
    expect(turn).toMatchObject({ steps: [], answer: "Ready.", waiting: [{ id: "t1" }] });
  });

  test("the summary follows the turn while it runs", () => {
    const running = lastTurn([assistant("m1", "Looking.", [call("t1", "running")])]);
    expect(stepsSummary(running, true).label).toBe("Call t1");
    expect(running.answer).toBe("");

    const between = lastTurn([assistant("m1", "", [call("t1", "success")]), assistant("m2", "")]);
    expect(stepsSummary(between, true).label).toBe("Thinking");

    const writing = lastTurn([assistant("m1", "", [call("t1", "success")]), assistant("m2", "It")]);
    expect(stepsSummary(writing, true).label).toBe("Writing");
    expect(stepsSummary(writing, false).label).toBe("Worked through 1 step");
  });

  test("the summary counts failed and denied steps", () => {
    const turn = lastTurn([
      assistant("m1", "", [call("t1", "error"), call("t2", "denied", true), call("t3", "error")]),
      assistant("m2", "Done."),
    ]);
    expect(stepsSummary(turn, false)).toEqual({
      label: "Worked through 3 steps",
      failed: 2,
      denied: 1,
    });
  });
});
