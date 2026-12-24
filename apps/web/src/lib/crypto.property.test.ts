import { expect, test } from "bun:test";

import * as fc from "fast-check";

import "./runner/test-database";

const { decryptSecret, encryptSecret, readSignedValue, signValue } = await import("./crypto");

const text = fc.string({ unit: "binary", maxLength: 200 });

test("a secret is read back exactly, and its text is not in what is stored", () => {
  fc.assert(
    fc.property(text, (value) => {
      const stored = encryptSecret(value);
      expect(decryptSecret(stored)).toBe(value);
      if (value.length >= 8) expect(stored).not.toContain(value);
      expect(encryptSecret(value)).not.toBe(stored);
    }),
  );
});

test("a stored secret that was changed anywhere is refused", () => {
  fc.assert(
    fc.property(text, fc.nat(), fc.integer({ min: 1, max: 255 }), (value, at, flip) => {
      const parts = encryptSecret(value)
        .split(".")
        .map((part) => Buffer.from(part, "base64url"));
      const bytes = Buffer.concat(parts);
      bytes[at % bytes.length]! ^= flip;
      const [iv, tag] = parts;
      const changed = [
        bytes.subarray(0, iv!.length),
        bytes.subarray(iv!.length, iv!.length + tag!.length),
        bytes.subarray(iv!.length + tag!.length),
      ];
      expect(() =>
        decryptSecret(changed.map((part) => part.toString("base64url")).join(".")),
      ).toThrow();
    }),
  );
});

test("a signed value is only read when nothing about it was changed", () => {
  const value = text.filter((candidate) => candidate.length > 0);
  fc.assert(
    fc.property(value, value, (original, other) => {
      const signed = signValue(original);
      expect(readSignedValue(signed)).toBe(original);
      const signature = signed.slice(signed.lastIndexOf("."));
      if (other !== original) expect(readSignedValue(`${other}${signature}`)).toBeNull();
      expect(readSignedValue(other)).toBeNull();
    }),
  );
});
