import { describe, expect, test } from "bun:test";

import { parseDotenv } from "./dotenv";

describe("parseDotenv", () => {
  test("reads plain assignments and skips comments and blank lines", () => {
    const text = "# database\nDATABASE_URL=postgres://u:p@host/db\n\nSTRIPE_KEY = sk_live_123\n";
    expect(parseDotenv(text)).toEqual([
      { name: "DATABASE_URL", value: "postgres://u:p@host/db" },
      { name: "STRIPE_KEY", value: "sk_live_123" },
    ]);
  });

  test("handles export, quotes and inline comments", () => {
    const text = [
      "export TOKEN=abc # the token",
      "COLOR=#fff",
      "SINGLE='keep # this'",
      'DOUBLE="line one\\nline two" # note',
      "EMPTY=",
    ].join("\r\n");
    expect(parseDotenv(text)).toEqual([
      { name: "TOKEN", value: "abc" },
      { name: "COLOR", value: "#fff" },
      { name: "SINGLE", value: "keep # this" },
      { name: "DOUBLE", value: "line one\nline two" },
      { name: "EMPTY", value: "" },
    ]);
  });

  test("keeps multi-line quoted values", () => {
    const text = 'KEY="-----BEGIN-----\nabc\n-----END-----"\nNEXT=1';
    expect(parseDotenv(text)).toEqual([
      { name: "KEY", value: "-----BEGIN-----\nabc\n-----END-----" },
      { name: "NEXT", value: "1" },
    ]);
  });

  test("normalises names and lets the last duplicate win", () => {
    expect(parseDotenv("api.key=1\nOTHER=2\nAPI_KEY=3")).toEqual([
      { name: "OTHER", value: "2" },
      { name: "API_KEY", value: "3" },
    ]);
  });

  test("returns nothing for text without assignments", () => {
    expect(parseDotenv("STRIPE_KEY")).toEqual([]);
    expect(parseDotenv("# FOO=bar")).toEqual([]);
  });
});
