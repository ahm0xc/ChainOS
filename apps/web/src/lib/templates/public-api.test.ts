import { describe, expect, test } from "bun:test";

import { allowPublicTemplateRequest } from "./public-limit";

describe("allowPublicTemplateRequest", () => {
  test("limits directory reads", () => {
    const ip = `test-${Date.now()}`;
    for (let i = 0; i < 60; i++) {
      expect(allowPublicTemplateRequest(ip)).toBe(true);
    }
    expect(allowPublicTemplateRequest(ip)).toBe(false);
  });
});
