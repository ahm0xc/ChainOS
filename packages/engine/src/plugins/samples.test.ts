import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../graph.ts";
import type { OutputShape } from "./output.ts";
import { builtInPlugins, defaultConfigOf, nodeOf, nodeTypeOf } from "./registry.ts";

function conformanceErrors(value: JsonValue, shape: OutputShape, path = "sample"): string[] {
  if (shape.type === "unknown") return [];
  if (value === null) {
    return shape.nullable || shape.type === "null" ? [] : [`${path} is null but not nullable`];
  }
  if (shape.type === "null") return [`${path} should be null`];
  if (shape.type === "string" || shape.type === "number" || shape.type === "boolean") {
    return typeof value === shape.type ? [] : [`${path} should be a ${shape.type}`];
  }
  if (shape.type === "list") {
    if (!Array.isArray(value)) return [`${path} should be a list`];
    const items = shape.items ?? { type: "unknown" };
    return value.flatMap((item, index) => conformanceErrors(item, items, `${path}[${index}]`));
  }
  if (typeof value !== "object" || Array.isArray(value)) return [`${path} should be an object`];
  const fields = shape.fields ?? {};
  const errors: string[] = [];
  for (const [key, field] of Object.entries(fields)) {
    if (!(key in value)) {
      if (!field.optional) errors.push(`${path}.${key} is missing`);
      continue;
    }
    errors.push(...conformanceErrors(value[key]!, field, `${path}.${key}`));
  }
  if (!shape.open) {
    for (const key of Object.keys(value)) {
      if (!(key in fields)) errors.push(`${path}.${key} is not declared`);
    }
  }
  return errors;
}

const sampled = builtInPlugins.flatMap((plugin) =>
  [...Object.entries(plugin.triggers ?? {}), ...Object.entries(plugin.actions ?? {})]
    .filter(([, definition]) => definition.sample !== undefined)
    .map(([name]) => nodeTypeOf(plugin.id, name)),
);

describe("node samples", () => {
  test("some nodes have samples", () => {
    expect(sampled.length).toBeGreaterThan(0);
  });

  test.each(sampled)("%s matches its declared output shape", (type) => {
    const node = nodeOf(type)!;
    const config = defaultConfigOf(type);
    const shape = node.outputShape(config);
    expect(shape).not.toBeNull();
    expect(conformanceErrors(node.sampleOutput(config), shape!)).toEqual([]);
  });
});
