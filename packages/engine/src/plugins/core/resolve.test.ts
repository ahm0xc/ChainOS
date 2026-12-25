import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import { resolveJsonText } from "./resolve.ts";

function evaluatorOf(values: Record<string, JsonValue>) {
  return async (expression: string) => values[expression] ?? null;
}

describe("resolveJsonText", () => {
  const evaluate = evaluatorOf({
    name: 'Ada "A"',
    count: 3,
    user: { id: 7 },
    attack: '", "admin": true, "x": "',
  });

  test("mixes quoted templates that have surrounding text with unquoted ones", async () => {
    const source = '{ "greeting": "Hi {{ name }}!", "user": {{ user }}, "count": {{ count }} }';
    expect(await resolveJsonText(source, evaluate)).toEqual({
      greeting: 'Hi Ada "A"!',
      user: { id: 7 },
      count: 3,
    });
  });

  test("keeps a quoted value inside its string", async () => {
    const source = '{ "note": "{{ attack }}", "user": {{ user }}, "who": "{{ name }}" }';
    expect(await resolveJsonText(source, evaluate)).toEqual({
      note: '", "admin": true, "x": "',
      user: { id: 7 },
      who: 'Ada "A"',
    });
  });

  test("writes an unquoted string as a JSON string and skips escaped quotes", async () => {
    const source = '{ "said": "\\"{{ count }}\\"", "name": {{ name }} }';
    expect(await resolveJsonText(source, evaluate)).toEqual({ said: '"3"', name: 'Ada "A"' });
  });
});
