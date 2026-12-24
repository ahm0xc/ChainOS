import { expect, test } from "bun:test";

import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import * as fc from "fast-check";

import { findLeaks } from "./leaks";

function graphWith(config: Record<string, JsonValue>): WorkflowGraph {
  return {
    nodes: [
      {
        id: "n",
        key: "http_1",
        type: "http_request",
        position: { x: 0, y: 0 },
        config,
        onError: "stop",
      },
    ],
    edges: [],
  };
}

const plain = fc.stringMatching(/^[a-z ]{0,12}$/);
const secretText = fc.stringMatching(/^[A-Za-z0-9]{16,40}$/);
const expression = fc.constantFrom(
  "{{ trigger.id }}",
  "{{ secrets.API_KEY }}",
  "{{ nodes.a.b }}",
  "{{x}}",
  "{{ nodes.sign.make({a:{b:1}}).concat(secrets.TOKEN) }}",
  "{{ secrets.TOKEN || '}}' + nodes.fallback.value }}",
);
const credential = fc.oneof(
  fc
    .tuple(fc.constantFrom("sk_live_", "sk-", "ghp_", "xoxb-", "AKIA", "github_pat_"), secretText)
    .map((parts) => parts.join("")),
  fc.tuple(secretText, secretText, secretText).map((parts) => `eyJ${parts.join(".")}`),
);
const sensitiveName = fc.constantFrom("password", "apiKey", "Authorization", "X-Auth-Token");

function nested(depth: number, value: JsonValue): JsonValue {
  let result = value;
  for (let level = 0; level < depth; level++) result = level % 2 ? [result] : { inner: result };
  return result;
}

test("a known secret is found wherever it is", () => {
  fc.assert(
    fc.property(secretText, plain, plain, fc.nat(5), (secret, before, after, depth) => {
      const leaks = findLeaks(graphWith({ field: nested(depth, `${before}${secret}${after}`) }), [
        secret,
      ]);
      expect(leaks.some((leak) => leak.kind === "secret-value")).toBe(true);
    }),
  );
});

test("a pasted credential is found beside, between and inside expressions", () => {
  const around = fc.oneof(fc.constant(""), expression, plain);
  fc.assert(
    fc.property(credential, around, around, fc.boolean(), (value, before, after, isInside) => {
      const text = isInside ? `{{ '${value}' }}` : `${before} ${value} ${after}`;
      expect(findLeaks(graphWith({ field: text }), [])).not.toEqual([]);
    }),
  );
});

test("a value in a sensitive field is found between expressions", () => {
  const around = fc.oneof(fc.constant(""), expression);
  fc.assert(
    fc.property(sensitiveName, secretText, around, around, (name, value, before, after) => {
      const text = `${before}${value}${after}`;
      expect(findLeaks(graphWith({ [name]: text }), [])).not.toEqual([]);
      const headers = [{ key: name, value: text }];
      expect(findLeaks(graphWith({ headers }), [])).not.toEqual([]);
    }),
  );
});

test("a secret in a query is found whatever comes before it", () => {
  const short = fc.stringMatching(/^[a-z]{0,7}$/);
  const queryName = fc.constantFrom("key", "token", "sig", "api_key");
  fc.assert(
    fc.property(
      fc.array(fc.tuple(queryName, short), { maxLength: 4 }),
      queryName,
      secretText,
      (before, name, value) => {
        const query = [...before, [name, value]].map((pair) => pair.join("=")).join("&");
        const url = `https://example.com/?${query}`;
        expect(findLeaks(graphWith({ url }), [])).not.toEqual([]);
      },
    ),
  );
});

test("a field made only of expressions is never reported", () => {
  fc.assert(
    fc.property(
      sensitiveName,
      fc.array(expression, { minLength: 1, maxLength: 4 }),
      fc.constantFrom("", " "),
      (name, parts, gap) => {
        const text = parts.join(gap);
        const graph = graphWith({ [name]: text, headers: [{ key: name, value: text }] });
        expect(findLeaks(graph, [])).toEqual([]);
      },
    ),
  );
});
