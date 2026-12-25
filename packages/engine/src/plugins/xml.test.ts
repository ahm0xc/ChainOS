import { describe, expect, test } from "bun:test";

import { childOf, decodeXml, parseXml } from "./xml.ts";

describe("xml", () => {
  test("reads elements, attributes, text and CDATA and skips the rest", () => {
    const root = parseXml(
      '<?xml version="1.0"?><!DOCTYPE a><D:a x="1 > 0" d:y=\'&amp;\'><!-- <no/> --><b/>t &lt;<![CDATA[<raw>]]></D:a >',
    );
    const element = childOf(root, "a");
    expect(element?.attributes).toEqual({ x: "1 > 0", y: "&" });
    expect(element?.text).toBe("t <<raw>");
    expect(element?.children.map((child) => child.name)).toEqual(["b"]);
  });

  test("leaves a name that is not an XML entity as it is", () => {
    expect(decodeXml("&constructor; &toString; &__proto__; &AMP;")).toBe(
      "&constructor; &toString; &__proto__; &",
    );
  });

  test("markup that never ends does not stall the server", () => {
    const pieces = ["<!--", "<![CDATA[", "<?", "<!", "</", "<a", '<a "', '<a x="', "<a "];
    const sources = [
      ...pieces.map((piece) => `<Error>${piece.repeat(100_000)}`),
      `<${"a".repeat(1_000_000)}`,
      `</${"a".repeat(1_000_000)}`,
      `<a ${"b".repeat(1_000_000)}>`,
      `<a ${"b ".repeat(500_000)}>`,
    ];
    const startedAt = performance.now();
    for (const source of sources) parseXml(source);
    expect(performance.now() - startedAt).toBeLessThan(1500);
  });
});
