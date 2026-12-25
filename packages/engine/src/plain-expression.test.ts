import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import * as fc from "fast-check";

import type { JsonValue } from "./graph.ts";
import { evaluatePlain, parsePlain } from "./plain-expression.ts";
import { createSandbox } from "./sandbox.ts";
import type { Sandbox } from "./sandbox.ts";

const trigger: JsonValue = {
  email: "a@example.com",
  count: 3,
  zero: 0,
  negative: -2.5,
  empty: "",
  digits: "42",
  yes: true,
  no: false,
  nothing: null,
  list: [1, "two", { three: 3 }, null, [5]],
  deep: { inner: { value: "x" }, "odd key": 1 },
  length: 9,
};
const nodes: { [key: string]: JsonValue } = { first: trigger, text: "hello", list: [3, 2, 1] };
const loop: JsonValue = { item: { id: 7, name: "Item" }, index: 2 };

let sandbox: Sandbox;
beforeAll(async () => {
  sandbox = await createSandbox({
    memoryBytes: 32 * 1024 * 1024,
    timeoutMs: 5000,
    today: "2026-03-02",
  });
  sandbox.setGlobal("trigger", trigger);
  sandbox.setGlobal("nodes", nodes);
  sandbox.setGlobal("loop", loop);
  sandbox.setGlobal("run", null);
});
afterAll(() => sandbox.dispose());

function evaluateHere(expression: string) {
  const plain = parsePlain(expression);
  if (!plain) return null;
  return evaluatePlain(plain, {
    valueOf: (root) => ({ trigger, nodes, loop, secrets: {}, run: null })[root],
    isUnchanged: () => true,
    hasPlainPrototypes: true,
  });
}

const names = [
  "email",
  "count",
  "zero",
  "negative",
  "empty",
  "digits",
  "yes",
  "no",
  "nothing",
  "list",
  "deep",
  "inner",
  "value",
  "length",
  "missing",
  "constructor",
  "item",
  "index",
  "id",
  "three",
];
const root = fc.constantFrom("trigger", "nodes.first", "nodes.text", "nodes.list", "loop", "run");
const key = fc.oneof(
  fc.constantFrom(...names).map((name) => `.${name}`),
  fc.constantFrom(...names).map((name) => `?.${name}`),
  fc.constantFrom("0", "2", "9", "-1", "'0'", '"odd key"', "loop.index").map((at) => `[${at}]`),
);
const path = fc
  .tuple(root, fc.array(key, { maxLength: 3 }))
  .map(([from, keys]) => from + keys.join(""));
const literal = fc.constantFrom(
  "0",
  "1",
  "2.5",
  "''",
  "'two'",
  '"42"',
  "true",
  "null",
  "undefined",
);
const operators = [
  "+",
  "-",
  "*",
  "/",
  "%",
  "<",
  ">",
  "<=",
  ">=",
  "==",
  "!=",
  "===",
  "!==",
  "&&",
  "||",
  "??",
];
const { expression } = fc.letrec<{ expression: string }>((tie) => ({
  expression: fc.oneof(
    { maxDepth: 4, depthSize: "small" },
    path,
    literal,
    fc
      .tuple(tie("expression"), fc.constantFrom(...operators), tie("expression"))
      .map(([left, operator, right]) => `${left} ${operator} ${right}`),
    tie("expression").map((inner) => `(${inner})`),
    fc
      .tuple(fc.constantFrom("!", "-", "+"), tie("expression"))
      .map(([sign, inner]) => `${sign}${inner}`),
    fc
      .tuple(tie("expression"), tie("expression"), tie("expression"))
      .map(([ask, yes, no]) => `${ask} ? ${yes} : ${no}`),
  ),
}));

describe("plain expressions", () => {
  test("give what the sandbox gives", async () => {
    let compared = 0;
    await fc.assert(
      fc.asyncProperty(expression, async (source) => {
        const here = evaluateHere(source);
        if (!here) return;
        compared++;
        expect(here.value).toEqual(await sandbox.evaluate(source));
      }),
      { numRuns: 5000 },
    );
    expect(compared).toBeGreaterThan(1000);
  });

  test.each([
    ["trigger.email", "a@example.com"],
    ["trigger.count + 1", 4],
    ["(nodes.first.missing ?? 0) + 1", 1],
    ["nodes['first'].deep['odd key'] === 1", true],
    ["trigger.list.length > 3 ? 'many' : 'few'", "many"],
    ["trigger.deep.gone?.value.more", null],
    ["loop.item", { id: 7, name: "Item" }],
  ])("%s is worked out here", (source, value) => {
    expect(evaluateHere(source)).toEqual({ value });
  });

  test.each([
    "trigger.list.map((x) => x)",
    "trigger.gone.value",
    "nodes",
    "missing",
    "trigger.email[0]",
    "trigger.constructor",
    "trigger.count = 4",
    "trigger.count++",
    "`a`",
    "'a\\n'",
    "0x10",
    "1 // 2",
    "1 /* 2 */",
    "a ?? b || c",
    "trigger.no || 1 ?? 2",
    "",
    "1, 2",
    "[1]",
    "010",
    "trigger.yes ?? trigger.no && 1",
    "new Date()",
    "trigger.__proto__",
    "this",
    "1n",
  ])("%s is left to the sandbox", (source) => {
    expect(evaluateHere(source)).toBeNull();
  });

  test("a result is a copy", () => {
    const result = evaluateHere("trigger.deep")?.value as { inner: JsonValue };
    result.inner = 1;
    expect(evaluateHere("trigger.deep.inner")).toEqual({ value: { value: "x" } });
  });

  test("values that JSON would change are left to the sandbox", () => {
    const odd = { at: new Date(0), many: Number.NaN } as unknown as JsonValue;
    for (const source of ["trigger.at", "trigger.many"]) {
      const scope = { valueOf: () => odd, isUnchanged: () => true, hasPlainPrototypes: true };
      expect(evaluatePlain(parsePlain(source)!, scope)).toBeNull();
    }
  });
});
