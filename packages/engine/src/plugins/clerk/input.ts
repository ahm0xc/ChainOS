import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const maxInvitationDays = 365;

export const accessChanges = ["ban", "unban", "lock", "unlock"] as const;

export const sessionStatuses = [
  "any",
  "active",
  "pending",
  "ended",
  "expired",
  "removed",
  "replaced",
  "revoked",
  "abandoned",
] as const;

export const invitationStatuses = ["any", "pending", "accepted", "revoked", "expired"] as const;

export const userOrders = ["newest", "oldest", "last_active", "last_sign_in"] as const;

export const userOrderParams: Record<(typeof userOrders)[number], string> = {
  newest: "-created_at",
  oldest: "+created_at",
  last_active: "-last_active_at",
  last_sign_in: "-last_sign_in_at",
};

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

// An empty filter lists everything, which is only right when the author left the field empty. One
// that was filled in and resolved to nothing would hand the next step unrelated records.
export function requireFilled(
  written: Record<string, JsonValue>,
  resolved: Record<string, JsonValue>,
  fields: { name: string; label: string }[],
) {
  const emptied = fields.find(({ name }) => !isBlank(written[name]) && isBlank(resolved[name]));
  if (emptied) {
    throw new Error(
      `${emptied.label} came out empty. Check what it is filled from, or clear the field to list everything.`,
    );
  }
}

export function optionalText(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function idOf(value: JsonValue | undefined, label: string) {
  const id = optionalText(value);
  if (!id) throw new Error(`Enter ${label}.`);
  return id;
}

export function pathIdOf(value: JsonValue | undefined, label: string) {
  return encodeURIComponent(idOf(value, label));
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function emailOf(value: JsonValue | undefined) {
  const email = idOf(value, "an email address");
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) {
    throw new Error(`${email} is not an email address.`);
  }
  return email;
}

export function metadataOf(value: JsonValue | undefined, label: string): JsonRecord | null {
  if (isBlank(value)) return null;
  let parsed: JsonValue | undefined = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON. Use an object such as { "plan": "pro" }.`);
    }
  }
  if (!isRecord(parsed)) {
    throw new Error(`${label} must be a JSON object such as { "plan": "pro" }.`);
  }
  return parsed;
}

export function expiryDaysOf(value: JsonValue | undefined) {
  if (isBlank(value)) return null;
  const days = Number(textOf(value ?? "").trim());
  if (!Number.isInteger(days) || days < 1 || days > maxInvitationDays) {
    throw new Error(`Days until it expires must be a whole number from 1 to ${maxInvitationDays}.`);
  }
  return days;
}

export function withoutEmpty(fields: Record<string, JsonValue | null>): JsonRecord {
  const kept: JsonRecord = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) kept[name] = value;
  }
  return kept;
}
