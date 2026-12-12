import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { maxListResults } from "./api.ts";

const dayMs = 24 * 60 * 60 * 1000;
const maxGrantDays = 3650;
const maxAttributes = 50;
const maxAttributeNameLength = 40;
const maxAttributeValueLength = 500;

export const expiryModes = ["days", "date"] as const;

export const environmentFilters = ["both", "production", "sandbox"] as const;

export const revenueTypes = ["revenue", "revenue_net_of_taxes", "proceeds"] as const;

export type AttributePair = { key: string; value: string };

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function idOf(value: JsonValue | undefined, label: string) {
  const id = textOf(value ?? "").trim();
  if (!id) throw new Error(`Enter a ${label}.`);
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

export function dayOf(value: JsonValue | undefined, label: string) {
  const text = textOf(value ?? "").trim();
  const day = text.slice(0, 10);
  const time = Date.parse(`${day}T00:00:00Z`);
  const valid =
    /^\d{4}-\d{2}-\d{2}(?:$|[T\s])/.test(text) &&
    !Number.isNaN(time) &&
    new Date(time).toISOString().slice(0, 10) === day;
  if (!valid) throw new Error(`${label} must be a date like 2026-12-31.`);
  return day;
}

export function currencyOf(value: JsonValue | undefined) {
  const currency = textOf(value ?? "")
    .trim()
    .toUpperCase();
  if (!currency) return null;
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new Error("Currency must be a three letter code such as USD.");
  }
  return currency;
}

export function expiryOf(
  config: { expiryMode: (typeof expiryModes)[number]; days: JsonValue; expiresAt: JsonValue },
  now = Date.now(),
) {
  if (config.expiryMode === "days") {
    const days = Number(textOf(config.days).trim());
    if (!Number.isFinite(days) || days <= 0 || days > maxGrantDays) {
      throw new Error(`Days must be a number above 0 and up to ${maxGrantDays}, such as 30.`);
    }
    return Math.round(now + days * dayMs);
  }
  const text = textOf(config.expiresAt).trim();
  if (!text) throw new Error("Enter the date and time the access ends.");
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(`${text} is not a date. Use a format like 2026-12-31T00:00:00Z.`);
  }
  if (time <= now) throw new Error("The date the access ends must be in the future.");
  return time;
}

export function attributesOf(pairs: AttributePair[]) {
  const attributes = pairs
    .map((pair) => ({ name: pair.key.trim(), value: pair.value }))
    .filter((pair) => pair.name);
  if (attributes.length === 0) throw new Error("Add at least one attribute.");
  if (attributes.length > maxAttributes) {
    throw new Error(`RevenueCat accepts at most ${maxAttributes} attributes at a time.`);
  }
  for (const attribute of attributes) {
    if (attribute.name.length > maxAttributeNameLength) {
      throw new Error(
        `The attribute name ${attribute.name} is longer than ${maxAttributeNameLength} characters.`,
      );
    }
    if (attribute.value.length > maxAttributeValueLength) {
      throw new Error(
        `The value of ${attribute.name} is longer than ${maxAttributeValueLength} characters.`,
      );
    }
  }
  return attributes.map((attribute) => ({
    name: attribute.name,
    value: attribute.value === "" ? null : attribute.value,
  }));
}
