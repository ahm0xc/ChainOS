import { describe, expect, test } from "bun:test";

import { templateShareReturnPath } from "~/lib/return-path";

describe("after-login share path", () => {
  test("accepts only a same-origin /t/ path", () => {
    expect(templateShareReturnPath("/t/share-token")).toBe("/t/share-token");
    expect(templateShareReturnPath("/templates/abc")).toBeNull();
    expect(templateShareReturnPath("https://evil.example/t/share-token")).toBeNull();
  });
});
