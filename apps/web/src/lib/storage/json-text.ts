import type { JsonValue } from "@repo/engine/graph";

import { maxStoredValueBytes } from "./schemas";

export type ParsedJson = { ok: true; value: JsonValue } | { ok: false; error: string };

export function parseJsonText(text: string): ParsedJson {
  if (!text.trim()) return { ok: false, error: "Enter a value. Use null for an empty one." };
  let value: JsonValue;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "That isn’t valid JSON." };
  }
  if (JSON.stringify(value).length > maxStoredValueBytes) {
    return { ok: false, error: "A stored value can be at most 256 KB." };
  }
  return { ok: true, value };
}

export function formatJson(value: unknown) {
  return JSON.stringify(value ?? null, null, 2);
}
