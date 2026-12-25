import { describe, expect, test } from "bun:test";

import { isPrivateAddress } from "./network-guard.ts";

describe("private addresses", () => {
  test("includes Teredo and translated IPv4 addresses that point inside", () => {
    for (const address of [
      "2001::1",
      "2001:0:4136:e378:8000:63bf:3fff:fdd2",
      "::ffff:0:127.0.0.1",
      "::ffff:0:a9fe:a9fe",
      "::ffff:127.0.0.1",
    ]) {
      expect(isPrivateAddress(address)).toBe(true);
    }
  });

  test("leaves public addresses alone", () => {
    for (const address of ["2001:4860:4860::8888", "::ffff:0:8.8.8.8", "::ffff:8.8.8.8"]) {
      expect(isPrivateAddress(address)).toBe(false);
    }
  });
});
