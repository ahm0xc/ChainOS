import type { JsonValue } from "./graph.ts";

const placeholder = "[secret]";

export function createRedactor(sensitive: string[]) {
  const values = [...new Set(sensitive)]
    .filter((value) => value.length >= 4)
    .sort((a, b) => b.length - a.length);
  const escaped = values.map((value) => JSON.stringify(value).slice(1, -1));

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

  return { text, json };
}
