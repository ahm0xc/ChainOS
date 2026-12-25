import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import { nodeOf } from "../registry.ts";

async function bodySentBy(
  bodyType: "json" | "text" | "form",
  body: string,
  values: Record<string, JsonValue> = {},
) {
  const definition = nodeOf("http_request");
  if (!definition?.run) throw new Error("The node is not registered.");
  let sent: string | null = null;
  await definition.run({
    config: definition.config.parse({
      method: "POST",
      url: "https://api.example.com",
      bodyType,
      body,
    }),
    evaluate: async (expression: string) => values[expression] ?? null,
    setInput: () => {},
    http: {
      request: async (request: { body: string | null }) => {
        sent = request.body;
        return { status: 200, headers: {}, body: {} };
      },
    },
  } as never);
  return sent as string | null;
}

const jsonSentBy = async (body: string, values: Record<string, JsonValue>) =>
  JSON.parse((await bodySentBy("json", body, values))!) as JsonValue;

describe("HTTP Request JSON body", () => {
  const attack = 'x", "role": "admin';

  test("a value inside quotes stays inside its string", async () => {
    expect(await jsonSentBy('{ "name": "Hi {{ name }}" }', { name: attack })).toEqual({
      name: `Hi ${attack}`,
    });
    expect(await jsonSentBy('{ "note": "{{ note }}" }', { note: "a\nb\\" })).toEqual({
      note: "a\nb\\",
    });
  });

  test("a value outside quotes is written as JSON", async () => {
    const source = '{ "limit": {{ limit }}, "tags": {{ tags }}, "gone": {{ gone }} }';
    expect(await jsonSentBy(source, { limit: '1, "role": "admin"', tags: ["a"] })).toEqual({
      limit: '1, "role": "admin"',
      tags: ["a"],
      gone: null,
    });
  });

  test("a body that is one expression is sent as that value", async () => {
    expect(await bodySentBy("json", "{{ x }}", { x: '{"a":1}' })).toBe('{"a":1}');
    expect(await bodySentBy("json", " {{ x }}\n", { x: { a: 1 } })).toBe(' {"a":1}\n');
  });

  test("the text around expressions is sent as typed", async () => {
    const source = '{\n  "id": 12345678901234567890,\n  "n": {{ n }}\n}';
    expect(await bodySentBy("json", source, { n: 1 })).toBe(source.replace("{{ n }}", "1"));
  });

  test("text and form bodies are filled in as they are", async () => {
    expect(await bodySentBy("text", 'say "{{ x }}"', { x: attack })).toBe(`say "${attack}"`);
    expect(await bodySentBy("form", "a={{ x }}", { x: 'b"c' })).toBe("a=b%22c");
  });
});
