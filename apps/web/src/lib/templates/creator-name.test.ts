import { describe, expect, test } from "bun:test";

import { publicCreatorName } from "./creator-name";

const owner = { name: "Ada Lovelace", email: "ada@example.com" };

describe("publicCreatorName", () => {
  test("keeps a normal requested or owner name", () => {
    expect(publicCreatorName("Ada", owner)).toBe("Ada");
    expect(publicCreatorName(undefined, owner)).toBe("Ada Lovelace");
  });

  test("never uses an email address as the public creator name", () => {
    expect(publicCreatorName("ada@example.com", owner)).toBe("Anonymous");
    expect(publicCreatorName("other@mail.test", owner)).toBe("Anonymous");
    expect(
      publicCreatorName(undefined, { name: "ada@example.com", email: "ada@example.com" }),
    ).toBe("Anonymous");
    expect(publicCreatorName("  owner@example.com  ", owner)).toBe("Anonymous");
  });

  test("does not treat ordinary names with an at-sign as emails", () => {
    expect(publicCreatorName("Meet @ Ada", owner)).toBe("Meet @ Ada");
  });
});
