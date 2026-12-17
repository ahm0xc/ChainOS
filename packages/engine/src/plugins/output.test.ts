import { describe, expect, test } from "bun:test";

import { templateSpans } from "../expressions.ts";
import { mergeShapes, out, overlayShapes, shapeOfValue } from "./output.ts";
import { defaultConfigOf, nodeDefinitions } from "./registry.ts";

describe("node outputs", () => {
  test("every node says what it returns", () => {
    const missing = nodeDefinitions
      .filter((node) => node.outputShape(defaultConfigOf(node.type)) === null)
      .map((node) => node.type);
    expect(missing).toEqual([]);
  });

  test("a form trigger returns its own fields", () => {
    const form = nodeDefinitions.find((node) => node.type === "form_trigger")!;
    const shape = form.outputShape({
      fields: [
        { id: "a", name: "email", type: "email" },
        { id: "b", name: "agree", type: "checkbox" },
      ],
    });
    expect(Object.keys(shape?.fields ?? {})).toEqual(["email", "agree"]);
    expect(shape?.fields?.agree?.type).toBe("boolean");
  });
});

describe("shapes", () => {
  test("reads a shape from a value", () => {
    const shape = shapeOfValue({ id: 1, tags: ["a"], owner: null });
    expect(shape.fields?.id).toEqual({ type: "number", example: 1 });
    expect(shape.fields?.tags?.items?.type).toBe("string");
    expect(shape.fields?.owner?.nullable).toBe(true);
  });

  test("merges list items, marking keys that are not always there", () => {
    const shape = shapeOfValue([{ id: 1 }, { id: 2, note: "x" }]);
    expect(shape.items?.fields?.id?.optional).toBeUndefined();
    expect(shape.items?.fields?.note?.optional).toBe(true);
    expect(mergeShapes({ type: "string" }, { type: "number" }).type).toBe("unknown");
  });

  test("lays real data over a declared shape", () => {
    const declared = out.object({
      status: out.number("The status code."),
      body: out.unknown("The response body."),
    });
    const shape = overlayShapes(declared, shapeOfValue({ status: 200, body: { ok: true } }));
    expect(shape.fields?.status).toEqual({
      type: "number",
      example: 200,
      description: "The status code.",
    });
    expect(shape.fields?.body?.fields?.ok?.type).toBe("boolean");
    expect(shape.fields?.body?.description).toBe("The response body.");
  });
});

describe("template spans", () => {
  test("finds every expression by offset", () => {
    expect(templateSpans("a {{ b }} c {{ d")).toEqual([
      { open: 2, close: 7 },
      { open: 12, close: -1 },
    ]);
    expect(templateSpans('{{ "}}" + {a: {b: 1}}.a.b }}')).toEqual([{ open: 0, close: 26 }]);
  });
});
