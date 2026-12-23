import { describe, expect, test } from "bun:test";

import { createRedactor, sensitiveValuesOf } from "./redact.ts";

describe("redaction", () => {
  test("string and number values of a JSON object value count as secrets", () => {
    expect(
      sensitiveValuesOf([
        '{ "X-Gateway-Key": "gk_abc123", "X-Port": 44321, "X-On": true }',
        "plain",
      ]),
    ).toEqual([
      '{ "X-Gateway-Key": "gk_abc123", "X-Port": 44321, "X-On": true }',
      "gk_abc123",
      "44321",
      "plain",
    ]);
    expect(sensitiveValuesOf(["[1, 2]", "{ broken", '"quoted"'])).toEqual([
      "[1, 2]",
      "{ broken",
      '"quoted"',
    ]);
  });

  test("short nested values stay under the minimum length rule", () => {
    const redactor = createRedactor(sensitiveValuesOf(['{ "A": "gk_abc123", "B": "ab" }']));
    expect(redactor.text("key gk_abc123 and ab")).toBe("key [secret] and ab");
    expect(redactor.json({ echoed: "gk_abc123" })).toEqual({ echoed: "[secret]" });
  });
});
