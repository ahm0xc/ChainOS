import { describe, expect, test } from "bun:test";

import { resolveJsonSource } from "./expressions.ts";
import type { JsonValue } from "./graph.ts";

const resolve = (source: string, value: JsonValue) => resolveJsonSource(source, async () => value);

describe("values outside quotes in JSON source", () => {
  test("cannot add keys or break out of their place", async () => {
    const attack = '1, "role": "admin"';
    const resolved = (await resolve('{ "limit": {{ x }} }', attack)) as string;
    expect(JSON.parse(resolved)).toEqual({ limit: attack });
  });

  test("keep their JSON type", async () => {
    for (const value of [5, true, null, [1, 2], { a: "b" }, "text", ""]) {
      const resolved = (await resolve('{ "v": {{ x }} }', value)) as string;
      expect(JSON.parse(resolved)).toEqual({ v: value });
    }
  });

  test("are used as they are when they are the whole field", async () => {
    expect(await resolve("{{ x }}", [1])).toEqual([1]);
    expect(await resolve("  {{ x }}\n", '{"a":1}')).toBe('  {"a":1}\n');
  });
});
