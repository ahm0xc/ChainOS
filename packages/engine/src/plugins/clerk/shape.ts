import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

function camelOf(key: string) {
  return key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

function isoOf(value: number) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

function primaryOf(list: JsonValue | undefined, id: JsonValue | undefined, field: string) {
  if (!Array.isArray(list)) return null;
  const match = list.find((item) => isRecord(item) && item.id === id) ?? list[0];
  return isRecord(match) ? stringOf(match[field]) : null;
}

function contactsOf(value: JsonRecord): JsonRecord {
  if (value.object !== "user" || !Array.isArray(value.email_addresses)) return {};
  return {
    email: primaryOf(value.email_addresses, value.primary_email_address_id, "email_address"),
    phone: primaryOf(value.phone_numbers, value.primary_phone_number_id, "phone_number"),
  };
}

export function shapeOf(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (!isRecord(value)) return value;
  const shaped: JsonRecord = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "object") continue;
    const name = camelOf(key);
    if (key.endsWith("_metadata")) shaped[name] = item;
    else if (key.endsWith("_at") && typeof item === "number") shaped[name] = isoOf(item);
    else shaped[name] = shapeOf(item);
  }
  return { ...shaped, ...contactsOf(value) };
}
