import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { parseCode, parseExpression, shapeOfCode, shapeOfExpression } from "./analyze";
import { expressionScopeOf } from "./scope";
import { describeAt, problemsIn, suggestionsAt } from "./suggest";

const scope = expressionScopeOf({
  nodeId: "c",
  nodes: [
    { id: "t", key: "form_1", type: "form_trigger", config: {} },
    { id: "s", key: "constructor", type: "set", config: { mode: "json", json: '{"a":[1]}' } },
    { id: "l", key: "toString", type: "loop", config: { items: "{{ nodes.constructor.a }}" } },
    { id: "c", key: "code_1", type: "code", config: { code: "" } },
  ],
  edges: [
    { source: "t", target: "s" },
    { source: "s", target: "l" },
    { source: "l", sourceHandle: "each", target: "c" },
  ],
  samples: {},
  secretNames: ["API_KEY", "valueOf"],
});

const inherited = Object.getOwnPropertyNames(Object.prototype);
const piece = fc.constantFrom(
  ...inherited,
  "nodes",
  "trigger",
  "secrets",
  "loop",
  "item",
  "Math",
  "JSON",
  ".",
  "?.",
  "(",
  ")",
  "[",
  "]",
  "{",
  "}",
  "=>",
  "x",
  "const x = ",
  "return ",
  "'",
  "`${",
  "map",
  "0",
  ",",
  " ",
  "\n",
  "...",
  "😀",
);
const code = fc.oneof(
  fc.array(piece, { maxLength: 14 }).map((pieces) => pieces.join("")),
  fc.string({ unit: "binary" }),
);

test("the editor can read any text at any position, whatever things are named", () => {
  fc.assert(
    fc.property(code, fc.nat(), fc.boolean(), (text, at, isCode) => {
      const source = isCode ? parseCode(text) : parseExpression(text, 0);
      const position = at % (text.length + 1);
      const options = { explicit: true, keywords: isCode, openOnBlank: true };
      const list = suggestionsAt(source, position, scope, options);
      if (list) {
        expect(list.from).toBeLessThanOrEqual(position);
        expect(list.to).toBeGreaterThanOrEqual(list.from);
      }
      describeAt(source, position, scope);
      for (const problem of problemsIn(source, scope, { syntax: true })) {
        expect(problem.from).toBeGreaterThanOrEqual(0);
        expect(problem.to).toBeGreaterThanOrEqual(problem.from);
      }
      shapeOfExpression(text, scope);
      shapeOfCode(text, scope);
    }),
    { numRuns: 4000 },
  );
});

test("a name that every object inherits is never mistaken for a value of its own", () => {
  const roots = ["Math", "JSON", "Object", "nodes", "trigger", "secrets", "loop", "item"];
  const texts = inherited.flatMap((name) => [name, ...roots.map((root) => `${root}.${name}`)]);
  for (const text of texts) {
    for (const source of [parseCode(text), parseExpression(text, 0)]) {
      for (let position = 0; position <= text.length; position++) {
        describeAt(source, position, scope);
        suggestionsAt(source, position, scope, {
          explicit: true,
          keywords: true,
          openOnBlank: true,
        });
      }
      problemsIn(source, scope, { syntax: true });
    }
    shapeOfExpression(text, scope);
    shapeOfCode(`return ${text}`, scope);
  }
});
