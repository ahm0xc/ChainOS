import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { templateSpans } from "../expressions.ts";
import { definePlugin } from "./contract.ts";
import { exampleOfShape, mergeShapes, out, overlayShapes, shapeOfValue } from "./output.ts";
import { createRegistry, defaultConfigOf, nodeDefinitions } from "./registry.ts";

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

describe("examples of shapes", () => {
  test("uses declared examples and falls back to empty values", () => {
    expect(exampleOfShape(out.string("A name.", "Ada"))).toBe("Ada");
    expect(exampleOfShape(out.number("A count.", 3))).toBe(3);
    expect(exampleOfShape({ type: "string" })).toBe("");
    expect(exampleOfShape({ type: "number" })).toBe(0);
    expect(exampleOfShape({ type: "boolean" })).toBe(false);
    expect(exampleOfShape({ type: "null" })).toBeNull();
    expect(exampleOfShape({ type: "unknown" })).toBeNull();
  });

  test("builds objects and lists, keeping optional fields", () => {
    const shape = out.object({
      id: out.number(),
      note: out.optional(out.string()),
      tags: out.list(out.string("A tag.", "urgent")),
      rows: out.list(out.object({ ok: out.boolean() })),
      anything: out.list(out.unknown()),
      bare: { type: "list" },
    });
    expect(exampleOfShape(shape)).toEqual({
      id: 0,
      note: "",
      tags: ["urgent"],
      rows: [{ ok: false }],
      anything: [],
      bare: [],
    });
  });

  test("an object with its own example uses it", () => {
    expect(exampleOfShape({ type: "object", example: { a: 1 }, fields: {} })).toEqual({ a: 1 });
  });
});

describe("sample outputs", () => {
  const plugin = definePlugin({
    id: "demo",
    name: "Demo",
    description: "Demo nodes.",
    icon: "demo",
    hosts: [],
    actions: {
      fixed: {
        label: "Fixed",
        description: "Returns a fixed sample.",
        keyPrefix: "fixed",
        config: z.object({}),
        fields: [],
        output: out.object({ id: out.number() }),
        sample: { id: 42 },
        run: async () => ({ output: null }),
      },
      echo: {
        label: "Echo",
        description: "Samples from its config.",
        keyPrefix: "echo",
        config: z.object({ word: z.string().default("hi") }),
        fields: [],
        sample: (config) => ({ said: config.word }),
        run: async () => ({ output: null }),
      },
      shaped: {
        label: "Shaped",
        description: "Has only an output shape.",
        keyPrefix: "shaped",
        config: z.object({}),
        fields: [],
        output: out.object({ name: out.string("A name.", "Ada") }),
        run: async () => ({ output: null }),
      },
      bare: {
        label: "Bare",
        description: "Declares nothing.",
        keyPrefix: "bare",
        config: z.object({}),
        fields: [],
        run: async () => ({ output: null }),
      },
    },
  });
  const demo = createRegistry([plugin]);

  test("prefers a declared sample, then the output shape, then null", () => {
    expect(demo.sampleOutputOf("demo.fixed", {})).toEqual({ id: 42 });
    expect(demo.sampleOutputOf("demo.echo", { word: "yo" })).toEqual({ said: "yo" });
    expect(demo.sampleOutputOf("demo.echo", { word: 5 })).toEqual({ said: "hi" });
    expect(demo.sampleOutputOf("demo.shaped", {})).toEqual({ name: "Ada" });
    expect(demo.sampleOutputOf("demo.bare", {})).toBeNull();
    expect(demo.sampleOutputOf("demo.missing", {})).toBeNull();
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
