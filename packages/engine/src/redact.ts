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

const oauthDetails = ["account", "scopes"];

export function secretValuesOf(values: InstallValues, fields: InstallFieldSpec[] = []) {
  const declared = new Set(fields.map((field) => field.name));
  const shown = new Set([
    ...oauthDetails.filter((name) => !declared.has(name)),
    ...fields.flatMap((field) => (field.redact === false ? [field.name] : [])),
  ]);
  return sensitiveValuesOf(
    Object.entries(values).flatMap(([name, value]) => (shown.has(name) ? [] : [value])),
  );
}

export function createRedactor(sensitive: string[]) {
  let values: string[] = [];

  function add(more: string[]) {
    values = [...new Set([...values, ...more])]
      .filter((value) => value.length >= 4)
      .sort((a, b) => b.length - a.length);
  }

  add(sensitive);

  function text(source: string) {
    let output = source;
    for (const value of values) output = output.split(value).join(placeholder);
    return output;
  }

  function redactKeys(source: object) {
    const entries = Object.entries(source);
    if (entries.every(([key]) => text(key) === key)) return source;
    const taken = new Set<string>();
    return Object.fromEntries(
      entries.map(([key, item]) => {
        const base = text(key);
        let name = base;
        for (let copy = 2; taken.has(name); copy++) name = `${base} ${copy}`;
        taken.add(name);
        return [name, item as unknown];
      }),
    );
  }

  function json(value: JsonValue): JsonValue {
    if (values.length === 0 || value === null) return value;
    let changed = false;
    const serialized = JSON.stringify(value, (_, item: unknown) => {
      let redacted = item;
      if (typeof item === "string") redacted = text(item);
      else if (typeof item === "number" && text(String(item)) !== String(item)) {
        redacted = text(String(item));
      } else if (item && typeof item === "object" && !Array.isArray(item)) {
        redacted = redactKeys(item);
      }
      if (redacted !== item) changed = true;
      return redacted;
    });
    return changed ? (JSON.parse(serialized) as JsonValue) : value;
  }

  return { text, json, add };
}
