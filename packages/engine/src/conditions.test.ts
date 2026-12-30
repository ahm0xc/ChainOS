import { describe, expect, test } from "bun:test";

import {
  checkCondition,
  conditionsIssue,
  evaluateConditions,
  sandboxedRegex,
} from "./conditions.ts";
import type { ConditionOptions, ConditionType } from "./conditions.ts";
import type { JsonValue } from "./graph.ts";

const strict: ConditionOptions = { caseSensitive: true, looseTypes: false };
const loose: ConditionOptions = { caseSensitive: true, looseTypes: true };

function check(
  type: ConditionType,
  left: JsonValue,
  operator: string,
  right: JsonValue = null,
  options: ConditionOptions = strict,
) {
  return checkCondition({ type, operator, left, right }, options, async (pattern, flags, text) =>
    new RegExp(pattern, flags).test(text),
  );
}

describe("checkCondition", () => {
  test("compares text", async () => {
    expect(await check("string", "Hello world", "contains", "world")).toBe(true);
    expect(await check("string", "Hello world", "notContains", "world")).toBe(false);
    expect(await check("string", "Hello", "startsWith", "He")).toBe(true);
    expect(await check("string", "Hello", "endsWith", "lo")).toBe(true);
    expect(await check("string", "Hello", "equals", "hello")).toBe(false);
    expect(await check("string", "Hello", "notEquals", "hello")).toBe(true);
  });

  test("ignores case when asked to", async () => {
    const options = { caseSensitive: false, looseTypes: false };
    expect(await check("string", "Hello", "equals", "hELLO", options)).toBe(true);
    expect(await check("string", "Hello", "regex", "^hel", options)).toBe(true);
    expect(await check("string", "Hello", "regex", "^hel")).toBe(false);
    expect(await check("list", ["Ada", "Bob"], "contains", "ada", options)).toBe(true);
    expect(await check("list", ["Ada", "Bob"], "contains", "ada")).toBe(false);
  });

  test("reads a regex written with slashes and flags", async () => {
    expect(await check("string", "Order 42", "regex", "/order \\d+/i")).toBe(true);
    expect(await check("string", "Order", "notRegex", "\\d")).toBe(true);
  });

  test("reads slashes as a regex literal only when valid flags follow", async () => {
    expect(await check("string", "/users/list", "regex", "/users/list")).toBe(true);
    expect(await check("string", "users", "regex", "/users/list")).toBe(false);
    expect(await check("string", "a/b/ii", "regex", "/b/ii")).toBe(true);
    expect(await check("string", "ORDER", "regex", "/order/i")).toBe(true);
  });

  test("compares numbers and reads the second value as a number", async () => {
    expect(await check("number", 5, "gt", "3")).toBe(true);
    expect(await check("number", 5, "lte", 5)).toBe(true);
    expect(await check("number", 5, "equals", "5.0")).toBe(true);
    expect(await check("number", 5, "notEquals", 6)).toBe(true);
  });

  test("a value of another type fails unless types are converted", async () => {
    expect(check("number", "5", "gt", "3")).rejects.toThrow("needs a number");
    expect(await check("number", "5", "gt", "3", loose)).toBe(true);
    expect(await check("string", 5, "equals", "5", loose)).toBe(true);
    expect(await check("boolean", "true", "isTrue", null, loose)).toBe(true);
    expect(await check("list", "[1, 2]", "lengthEquals", 2, loose)).toBe(true);
    expect(check("number", "abc", "gt", 3, loose)).rejects.toThrow("needs a number");
    expect(check("number", 5, "gt", "abc")).rejects.toThrow("second value");
  });

  test("compares dates", async () => {
    expect(await check("date", "2026-03-01", "after", "2026-02-28T23:00:00Z")).toBe(true);
    expect(await check("date", "2026-03-01", "before", "2026-02-01")).toBe(false);
    expect(await check("date", "2026-03-01T00:00:00Z", "equals", "2026-03-01")).toBe(true);
    expect(check("date", "soon", "after", "2026-02-01")).rejects.toThrow("needs a date");
  });

  test("compares booleans and lists", async () => {
    expect(await check("boolean", false, "isFalse")).toBe(true);
    expect(await check("boolean", true, "equals", "true")).toBe(true);
    expect(await check("list", [1, 2, 3], "contains", "2")).toBe(true);
    expect(await check("list", [1, 2, 3], "notContains", 4)).toBe(true);
    expect(await check("list", [1, 2, 3], "lengthGt", 2)).toBe(true);
  });

  test("checks presence without looking at the type", async () => {
    expect(await check("string", null, "exists")).toBe(false);
    expect(await check("number", 0, "exists")).toBe(true);
    expect(await check("object", null, "notExists")).toBe(true);
    expect(await check("object", {}, "isEmpty")).toBe(true);
    expect(await check("list", [], "isEmpty")).toBe(true);
    expect(await check("string", "", "isNotEmpty")).toBe(false);
    expect(await check("object", { a: 1 }, "isNotEmpty")).toBe(true);
  });

  test("a missing value is false, and true for the negated operators", async () => {
    expect(await check("number", null, "gt", 3)).toBe(false);
    expect(await check("string", null, "notEquals", "a")).toBe(true);
  });

  test("rejects an operator the type does not have", async () => {
    expect(check("object", {}, "contains", "a")).rejects.toThrow("does not support");
  });
});

describe("evaluateConditions", () => {
  const values: Record<string, JsonValue> = { "trigger.amount": 20, "trigger.name": "Ada" };
  const evaluate = async (expression: string) => values[expression] ?? null;
  const conditions = [
    { id: "a", left: "{{ trigger.amount }}", type: "number" as const, operator: "gt", right: "10" },
    {
      id: "b",
      left: "{{ trigger.name }}",
      type: "string" as const,
      operator: "equals",
      right: "Bob",
    },
  ];

  test("joins conditions with and or or and reports each one", async () => {
    const all = await evaluateConditions({ combinator: "and", conditions }, strict, evaluate);
    expect(all.result).toBe(false);
    expect(all.conditions).toEqual([
      { left: 20, operator: "number.gt", right: "10", result: true },
      { left: "Ada", operator: "string.equals", right: "Bob", result: false },
    ]);
    const any = await evaluateConditions({ combinator: "or", conditions }, strict, evaluate);
    expect(any.result).toBe(true);
  });

  test("no conditions is false", async () => {
    const none = await evaluateConditions({ combinator: "and", conditions: [] }, strict, evaluate);
    expect(none.result).toBe(false);
  });

  test("names the condition that failed", async () => {
    const bad = [{ ...conditions[1]!, type: "number" as const, operator: "gt" }];
    expect(
      evaluateConditions({ combinator: "and", conditions: bad }, strict, evaluate),
    ).rejects.toThrow("Condition 1 needs a number");
  });
});

describe("sandboxedRegex", () => {
  test("a failure reports the reason without the tested text", async () => {
    const text = "x".repeat(50_000);
    const evaluate = async (code: string): Promise<JsonValue> => {
      throw new Error(`{{ ${code} }} failed: Invalid regular expression: /(/: Unterminated group`);
    };
    const failure = await sandboxedRegex(evaluate)("(", "", text).catch((error: Error) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      "has a regex that could not run. Invalid regular expression: /(/: Unterminated group",
    );
  });
});

describe("conditionsIssue", () => {
  test("flags an empty list and an operator of another type", () => {
    expect(conditionsIssue([], "Add one.")).toBe("Add one.");
    expect(conditionsIssue([{ id: "a", type: "object", operator: "gt" }], "Add one.")).toContain(
      "Condition 1",
    );
    expect(conditionsIssue([{ id: "a", type: "number", operator: "gt" }], "Add one.")).toBeNull();
  });
});
