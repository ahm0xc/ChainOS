import { expect, test } from "bun:test";

import type { JsonValue } from "@repo/engine";
import * as fc from "fast-check";

import "./test-database";

const { limitPayload } = await import("./execute-run");

const value = fc.oneof(
  fc.jsonValue(),
  fc.string({ unit: "grapheme", maxLength: 400 }),
  fc.string({ unit: "binary", maxLength: 400 }),
) as fc.Arbitrary<JsonValue>;

test("a step keeps its whole value or a readable start of it that fits the limit", () => {
  fc.assert(
    fc.property(value, fc.integer({ min: 1, max: 600 }), (input, limit) => {
      const serialized = JSON.stringify(input);
      const kept = limitPayload(input, limit);
      if (Buffer.byteLength(serialized) <= limit) {
        expect(JSON.stringify(kept)).toBe(serialized);
        return;
      }
      const { truncated, preview } = kept as { truncated: boolean; preview: string };
      expect(truncated).toBe(true);
      expect(Buffer.byteLength(preview)).toBeLessThanOrEqual(limit);
      expect(Buffer.byteLength(preview)).toBeGreaterThan(limit - 4);
      expect(serialized.startsWith(preview)).toBe(true);
      expect(Buffer.from(preview).toString()).toBe(preview);
    }),
    { numRuns: 2000 },
  );
});
