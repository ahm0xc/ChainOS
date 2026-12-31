import { describe, expect, test } from "bun:test";

import { fileJsonSchemaOf } from "./json-schema";

describe("fileJsonSchemaOf", () => {
  test("describes a workflow file", () => {
    const schema = fileJsonSchemaOf("workflow");
    expect(schema.$id).toBe("https://chainos.run/schema/workflow/v1.json");
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.properties).toMatchObject({ format: { const: "chainos-workflow" } });
    expect(schema.properties.$schema).toMatchObject({ type: "string" });
    expect(schema.required).toEqual(
      expect.arrayContaining(["format", "formatVersion", "name", "graph", "requirements"]),
    );
    expect(schema.required).not.toContain("$schema");
  });

  test("describes a template file", () => {
    const schema = fileJsonSchemaOf("template");
    expect(schema.$id).toBe("https://chainos.run/schema/template/v1.json");
    expect(schema.properties).toMatchObject({ format: { const: "chainos-template" } });
    expect(schema.required).toEqual(expect.arrayContaining(["summary", "creatorName"]));
  });
});
