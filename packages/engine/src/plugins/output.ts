import type { JsonValue } from "../graph.ts";

export type OutputShapeType =
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "object"
  | "list"
  | "unknown";

export type OutputShape = {
  type: OutputShapeType;
  description?: string;
  example?: JsonValue;
  seen?: boolean;
  nullable?: boolean;
  optional?: boolean;
  fields?: Record<string, OutputShape>;
  items?: OutputShape;
  open?: boolean;
};

const maxDepth = 8;
const maxFields = 120;
const maxListSamples = 25;
const maxExampleLength = 160;

function described(shape: OutputShape, description?: string): OutputShape {
  return description ? { ...shape, description } : shape;
}

export const out = {
  string: (description?: string, example?: string): OutputShape =>
    described(
      example === undefined ? { type: "string" } : { type: "string", example },
      description,
    ),
  number: (description?: string, example?: number): OutputShape =>
    described(
      example === undefined ? { type: "number" } : { type: "number", example },
      description,
    ),
  boolean: (description?: string): OutputShape => described({ type: "boolean" }, description),
  unknown: (description?: string): OutputShape => described({ type: "unknown" }, description),
  object: (fields: Record<string, OutputShape>, description?: string): OutputShape =>
    described({ type: "object", fields }, description),
  record: (description?: string, fields: Record<string, OutputShape> = {}): OutputShape =>
    described({ type: "object", fields, open: true }, description),
  list: (items: OutputShape, description?: string): OutputShape =>
    described({ type: "list", items }, description),
  file: (description?: string): OutputShape =>
    described(
      {
        type: "object",
        fields: {
          name: { type: "string", description: "The file name." },
          mimeType: { type: "string", description: "The file's media type." },
          size: { type: "number", description: "The size in bytes." },
        },
        open: true,
      },
      description,
    ),
  nullable: (shape: OutputShape): OutputShape => ({ ...shape, nullable: true }),
  optional: (shape: OutputShape): OutputShape => ({ ...shape, optional: true }),
};

function exampleOf(value: string | number | boolean): JsonValue {
  if (typeof value !== "string" || value.length <= maxExampleLength) return value;
  return `${value.slice(0, maxExampleLength)}…`;
}

export function exampleOfShape(shape: OutputShape): JsonValue {
  if (shape.example !== undefined) return shape.example;
  if (shape.type === "string") return "";
  if (shape.type === "number") return 0;
  if (shape.type === "boolean") return false;
  if (shape.type === "object") {
    return Object.fromEntries(
      Object.entries(shape.fields ?? {}).map(([key, field]) => [key, exampleOfShape(field)]),
    );
  }
  if (shape.type === "list") {
    return shape.items && shape.items.type !== "unknown" ? [exampleOfShape(shape.items)] : [];
  }
  return null;
}

export function shapeOfValue(value: JsonValue | undefined, depth = 0): OutputShape {
  if (value === undefined) return { type: "unknown" };
  if (value === null) return { type: "null", nullable: true };
  if (typeof value === "string") return { type: "string", example: exampleOf(value) };
  if (typeof value === "number") return { type: "number", example: value };
  if (typeof value === "boolean") return { type: "boolean", example: value };
  if (depth >= maxDepth) return { type: Array.isArray(value) ? "list" : "object", open: true };
  if (Array.isArray(value)) {
    let items: OutputShape | null = null;
    for (const item of value.slice(0, maxListSamples)) {
      const next = shapeOfValue(item, depth + 1);
      items = items ? mergeShapes(items, next) : next;
    }
    return { type: "list", items: items ?? { type: "unknown" } };
  }
  const fields: Record<string, OutputShape> = {};
  const entries = Object.entries(value);
  for (const [key, inner] of entries.slice(0, maxFields)) {
    fields[key] = shapeOfValue(inner, depth + 1);
  }
  return entries.length > maxFields
    ? { type: "object", fields, open: true }
    : { type: "object", fields };
}

function mergeFields(first: Record<string, OutputShape>, second: Record<string, OutputShape>) {
  const fields: Record<string, OutputShape> = {};
  for (const key of new Set([...Object.keys(first), ...Object.keys(second)])) {
    const a = first[key];
    const b = second[key];
    fields[key] = a && b ? mergeShapes(a, b) : { ...(a ?? b)!, optional: true };
  }
  return fields;
}

export function mergeShapes(first: OutputShape, second: OutputShape): OutputShape {
  if (first.type === "null" || first.type === "unknown") {
    return first.type === "null" ? { ...second, nullable: true } : second;
  }
  if (second.type === "null" || second.type === "unknown") {
    return second.type === "null" ? { ...first, nullable: true } : first;
  }
  const flags = {
    ...(first.nullable || second.nullable ? { nullable: true } : {}),
    ...(first.optional || second.optional ? { optional: true } : {}),
  };
  const description = first.description ?? second.description;
  const base = description ? { description, ...flags } : flags;
  if (first.type !== second.type) return { type: "unknown", ...base };
  if (first.type === "object") {
    return {
      type: "object",
      fields: mergeFields(first.fields ?? {}, second.fields ?? {}),
      ...(first.open || second.open ? { open: true } : {}),
      ...base,
    };
  }
  if (first.type === "list") {
    const items =
      first.items && second.items
        ? mergeShapes(first.items, second.items)
        : (first.items ?? second.items ?? { type: "unknown" });
    return { type: "list", items, ...base };
  }
  const example = first.example ?? second.example;
  return example === undefined
    ? { type: first.type, ...base }
    : { type: first.type, example, ...base };
}

// Lays a shape seen in real data over a declared one. Real values win, and the
// declared shape keeps its descriptions and the fields the sample did not hold.
export function overlayShapes(declared: OutputShape, observed: OutputShape): OutputShape {
  if (observed.type === "unknown") return declared;
  if (observed.type === "null") return { ...declared, nullable: true };
  const description = declared.description ? { description: declared.description } : {};
  if (declared.type !== observed.type) return { ...observed, ...description };
  if (observed.type === "object") {
    const fields: Record<string, OutputShape> = {};
    const known = declared.fields ?? {};
    const seen = observed.fields ?? {};
    for (const key of new Set([...Object.keys(seen), ...Object.keys(known)])) {
      const a = known[key];
      const b = seen[key];
      fields[key] = a && b ? overlayShapes(a, b) : (b ?? { ...a!, optional: true });
    }
    return {
      ...observed,
      fields,
      ...(declared.open || observed.open ? { open: true } : {}),
      ...description,
    };
  }
  if (observed.type === "list") {
    const items =
      declared.items && observed.items
        ? overlayShapes(declared.items, observed.items)
        : (observed.items ?? declared.items ?? { type: "unknown" });
    return { ...observed, items, ...description };
  }
  return { ...observed, ...description };
}
