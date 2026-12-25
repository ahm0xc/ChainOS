import { describe, expect, test } from "bun:test";

import { createRedactor, secretValuesOf, sensitiveValuesOf } from "./redact.ts";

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

  test("a secret that is also a JSON token is redacted without breaking the value", () => {
    const redactor = createRedactor(["5432", "true", "null"]);
    expect(
      redactor.json({ port: 5432, long: 154321, other: 80, on: true, empty: null, text: "p=5432" }),
    ).toEqual({
      port: "[secret]",
      long: "1[secret]1",
      other: 80,
      on: true,
      empty: null,
      text: "p=[secret]",
    });
  });

  test("secrets in keys are redacted without losing entries", () => {
    const redactor = createRedactor(["key_one", "key_two"]);
    expect(redactor.json({ key_one: 1, key_two: [{ key_one: "key_two" }], plain: 2 })).toEqual({
      "[secret]": 1,
      "[secret] 2": [{ "[secret]": "[secret]" }],
      plain: 2,
    });
    const untouched = { plain: ["value"] };
    expect(redactor.json(untouched)).toBe(untouched);
  });

  test("the account and scopes of a sign-in are not secrets", () => {
    const values = { account: "ada@example.com", scopes: "read write", refreshToken: "rt_123456" };
    expect(secretValuesOf(values)).toEqual(["rt_123456"]);
    expect(secretValuesOf(values, [{ kind: "text", name: "account", label: "Account" }])).toEqual([
      "ada@example.com",
      "rt_123456",
    ]);
  });
});
