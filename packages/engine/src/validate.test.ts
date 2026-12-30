import { describe, expect, test } from "bun:test";

import type { GraphEdge, GraphNode, JsonValue } from "./graph.ts";
import { validateGraph } from "./validate.ts";

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function edge(source: string, target: string, sourceHandle = "out"): GraphEdge {
  return { id: `${source}:${sourceHandle}:${target}`, source, sourceHandle, target };
}

function messagesOf(nodes: GraphNode[], edges: GraphEdge[]) {
  return validateGraph({ nodes: [node("start", "manual_trigger"), ...nodes], edges }).map(
    (issue) => issue.message,
  );
}

describe("validateGraph for branching and loops", () => {
  test("accepts If, Switch and Loop nodes saved before the new options", () => {
    const issues = messagesOf(
      [
        node("check", "if", { condition: "{{ true }}" }),
        node("route", "switch", { value: "a", cases: [{ id: "c1", value: "a" }] }),
        node("each", "loop", { items: "{{ [] }}" }),
      ],
      [edge("start", "check"), edge("check", "route", "true"), edge("route", "each", "c1")],
    );
    expect(issues).toEqual([]);
  });

  test("asks for conditions and rules", () => {
    const bad = { id: "a", type: "object", operator: "gt" };
    expect(messagesOf([node("check", "if", { mode: "conditions" })], [])).toEqual([
      "check: Add at least one condition.",
    ]);
    expect(
      messagesOf([node("check", "if", { mode: "conditions", conditions: [bad] })], []),
    ).toEqual(["check: Condition 1 uses gt, which object values do not support."]);
    expect(messagesOf([node("route", "switch", { mode: "rules" })], [])).toEqual([
      "route: Add at least one rule.",
    ]);
    const rule = { id: "default", conditions: [{ id: "a" }] };
    expect(messagesOf([node("route", "switch", { mode: "rules", rules: [rule] })], [])).toEqual([
      "route: Rule 1 uses the id default, which is reserved.",
    ]);
  });

  test("flags a connection from an output the node no longer has", () => {
    const route = (config: Record<string, JsonValue>) => [
      node("route", "switch", config),
      node("next", "set"),
    ];
    const cases = { value: "a", cases: [{ id: "c1", value: "a" }] };
    const stale = "route: A connection leaves the output c1, which this node no longer has.";
    expect(messagesOf(route(cases), [edge("start", "route"), edge("route", "next", "c1")])).toEqual(
      [],
    );
    const changed = messagesOf(route({ ...cases, mode: "expression" }), [
      edge("start", "route"),
      edge("route", "next", "c1"),
    ]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toContain(stale);
    const lowered = messagesOf(route({ mode: "expression", outputCount: 1 }), [
      edge("route", "next", "1"),
    ]);
    expect(lowered[0]).toContain("leaves the output 1,");
    const noFallback = messagesOf(route({ ...cases, fallback: "none" }), [
      edge("route", "next", "default"),
    ]);
    expect(noFallback[0]).toContain("leaves the output default,");
    expect(
      messagesOf([node("check", "if", { condition: "{{ 1 }}" })], [edge("check", "start2", "out")]),
    ).toEqual(["A connection points at a node that no longer exists."]);
  });

  test("a Stop Loop node must sit inside a loop", () => {
    const nodes = [node("each", "loop", { items: "{{ [] }}" }), node("stop", "stop_loop")];
    expect(messagesOf(nodes, [edge("start", "each"), edge("each", "stop", "each")])).toEqual([]);
    expect(messagesOf(nodes, [edge("start", "each"), edge("each", "stop", "done")])).toEqual([
      "stop: Stop Loop only works after the Each output of a Loop.",
    ]);
  });
});
