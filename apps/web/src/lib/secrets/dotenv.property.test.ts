import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { parseDotenv } from "./dotenv";

const name = fc.stringMatching(/^[A-Z_][A-Z0-9_]{0,12}$/);
const entries = fc.uniqueArray(fc.record({ name, value: fc.string({ unit: "binary" }) }), {
  selector: (entry) => entry.name,
  maxLength: 8,
});

function quoted(value: string) {
  return `"${value
    .replace(/["\\]/g, "\\$&")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")}"`;
}

test("quoted values are read back exactly", () => {
  fc.assert(
    fc.property(entries, (written) => {
      const text = written.map((entry) => `${entry.name}=${quoted(entry.value)}`).join("\n");
      expect(parseDotenv(text)).toEqual(written);
    }),
  );
});

test("a comment never becomes part of a value", () => {
  const value = fc.stringMatching(/^[A-Za-z0-9#:/._-]{0,20}$/).filter((text) => text[0] !== "#");
  fc.assert(
    fc.property(
      name,
      value,
      fc.stringMatching(/^[A-Za-z0-9 #]*$/),
      fc.stringMatching(/^[ \t]+$/),
      (key, text, comment, gap) => {
        expect(parseDotenv(`${key}=${text}${gap}#${comment}`)).toEqual([
          { name: key, value: text },
        ]);
      },
    ),
  );
});

test("a hash that touches the equals sign belongs to the value", () => {
  expect(parseDotenv("COLOR=#fff\nEMPTY= # fill this in")).toEqual([
    { name: "COLOR", value: "#fff" },
    { name: "EMPTY", value: "" },
  ]);
});
