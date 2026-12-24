import type { JsonValue } from "./graph.ts";
import type { InstallFieldSpec, InstallValues } from "./plugins/contract.ts";

const placeholder = "[secret]";

function urlPasswordsOf(value: string) {
  const encoded = value.match(/^\s*[a-z][a-z0-9+.-]*:\/\/[^/?#\s]*?:([^/?#\s]*)@/i)?.[1];
  if (!encoded) return [];
  try {
    return [encoded, decodeURIComponent(encoded)];
  } catch {
    return [encoded];
  }
}

function nestedValuesOf(value: string): string[] {
  if (value.includes("://")) return urlPasswordsOf(value);
  if (!value.trimStart().startsWith("{")) return [];
  try {
    const parsed = JSON.parse(value) as JsonValue;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    return Object.values(parsed).flatMap((item) =>
      typeof item === "string" || typeof item === "number" ? [String(item)] : [],
    );
  } catch {
    return [];
  }
}

export function sensitiveValuesOf(values: string[]) {
  return values.flatMap((value) => [value, ...nestedValuesOf(value)]);
}

export function secretValuesOf(values: InstallValues, fields: InstallFieldSpec[] = []) {
  const shown = new Set(fields.flatMap((field) => (field.redact === false ? [field.name] : [])));
  return sensitiveValuesOf(
    Object.entries(values).flatMap(([name, value]) => (shown.has(name) ? [] : [value])),
  );
}

export function createRedactor(sensitive: string[]) {
  let values: string[] = [];
  let escaped: string[] = [];

  function add(more: string[]) {
    values = [...new Set([...values, ...more])]
      .filter((value) => value.length >= 4)
      .sort((a, b) => b.length - a.length);
    escaped = values.map((value) => JSON.stringify(value).slice(1, -1));
  }

  add(sensitive);

  function text(source: string) {
    let output = source;
    for (const value of values) output = output.split(value).join(placeholder);
    return output;
  }

  function json(value: JsonValue): JsonValue {
    if (values.length === 0 || value === null) return value;
    let serialized = JSON.stringify(value);
    let changed = false;
    for (const secret of escaped) {
      if (!serialized.includes(secret)) continue;
      serialized = serialized.split(secret).join(placeholder);
      changed = true;
    }
    return changed ? (JSON.parse(serialized) as JsonValue) : value;
  }

  return { text, json, add };
}
