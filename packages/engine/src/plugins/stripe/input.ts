import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { Pair } from "../contract.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type IdKind =
  | "customer"
  | "payment intent"
  | "invoice"
  | "subscription"
  | "refund"
  | "checkout session"
  | "product"
  | "price"
  | "coupon"
  | "payment method";

export const yesNo = ["no", "yes"] as const;

export const intervals = ["one_time", "day", "week", "month", "year"] as const;

const idExamples: Record<IdKind, { prefixes: string[]; example: string }> = {
  customer: { prefixes: ["cus_"], example: "cus_NffrFeUfNV2Hib" },
  "payment intent": { prefixes: ["pi_"], example: "pi_3MtwBwLkdIwHu7ix28a3tqPa" },
  invoice: { prefixes: ["in_"], example: "in_1MtHbELkdIwHu7ixl4OzzPMv" },
  subscription: { prefixes: ["sub_"], example: "sub_1MowQVLkdIwHu7ixeRlqHVzs" },
  refund: { prefixes: ["re_", "pyr_"], example: "re_1Nispe2eZvKYlo2Cd31jOCgZ" },
  "checkout session": { prefixes: ["cs_"], example: "cs_test_a11YYufWQzNY63zpQ6QSNRQhkUpVph4W" },
  product: { prefixes: [], example: "prod_NWjs8kKbJWmuuc" },
  price: { prefixes: [], example: "price_1MoBy5LkdIwHu7ixZhnattbh" },
  coupon: { prefixes: [], example: "SUMMER25" },
  "payment method": {
    prefixes: ["pm_", "card_", "src_", "ba_"],
    example: "pm_1MqLiJLkdIwHu7ixUEgbFdYF",
  },
};

const idPattern = /^[A-Za-z0-9_.-]+$/;

const currencyPattern = /^[A-Za-z]{3}$/;

const amountHelp =
  "Use a whole number in the smallest unit of the currency, such as 1999 for 19.99 USD.";

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalText(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requiredText(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function idOf(value: JsonValue | undefined, kind: IdKind) {
  const text = requiredText(value, `the ID of the ${kind}`);
  const { prefixes, example } = idExamples[kind];
  const known = prefixes.length === 0 || prefixes.some((prefix) => text.startsWith(prefix));
  if (!known || !idPattern.test(text)) {
    throw new Error(`${text} is not a Stripe ${kind}. Use its ID, such as ${example}.`);
  }
  return text;
}

export function optionalIdOf(value: JsonValue | undefined, kind: IdKind) {
  return isBlank(value) ? null : idOf(value, kind);
}

// A refund is made against a payment intent, or against a charge for older payments.
export function paymentRefOf(value: JsonValue | undefined): JsonRecord {
  const text = requiredText(value, "a payment intent or charge ID");
  if (!idPattern.test(text) || !/^(pi|ch|py)_/.test(text)) {
    throw new Error(
      `${text} is not a Stripe payment. Use a payment intent ID such as pi_3MtwBwLkdIwHu7ix28a3tqPa, or a charge ID that starts with ch_.`,
    );
  }
  return text.startsWith("pi_") ? { payment_intent: text } : { charge: text };
}

function wholeNumberOf(value: JsonValue | undefined) {
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  return Number.isInteger(number) ? number : null;
}

export function amountOf(value: JsonValue | undefined, label = "Amount") {
  if (isBlank(value)) return null;
  const amount = wholeNumberOf(value);
  if (amount === null || amount < 0) throw new Error(`${label} is not an amount. ${amountHelp}`);
  return amount;
}

export function requiredAmountOf(value: JsonValue | undefined, label = "Amount") {
  const amount = amountOf(value, label);
  if (amount === null) throw new Error(`Enter an amount. ${amountHelp}`);
  return amount;
}

export function currencyOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a currency");
  if (!currencyPattern.test(text)) {
    throw new Error(`${text} is not a currency. Use a three-letter code such as usd or eur.`);
  }
  return text.toLowerCase();
}

export function countOf(value: JsonValue | undefined, label: string) {
  if (isBlank(value)) return null;
  const count = wholeNumberOf(value);
  if (count === null || count < 1) throw new Error(`${label} must be a whole number above zero.`);
  return count;
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = wholeNumberOf(value);
  if (number === null || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function urlOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  if (!/^https?:\/\/\S+$/i.test(text)) {
    throw new Error(`${label} is not a web address. Start it with https://.`);
  }
  return text;
}

export function secondsOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  const time = /^\d{10}$/.test(text) ? Number(text) * 1000 : Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(
      `${label} is not a date. Use a format like 2026-12-31 or 2026-12-31T09:00:00Z.`,
    );
  }
  return Math.floor(time / 1000);
}

export function metadataOf(pairs: Pair[]): JsonRecord {
  const entries = pairs
    .map((pair) => [pair.key.trim(), pair.value] as const)
    .filter(([key]) => key);
  return entries.length > 0 ? { metadata: Object.fromEntries(entries) } : {};
}

export function jsonRecordOf(value: JsonValue | undefined, label: string): JsonRecord {
  if (isBlank(value)) return {};
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON.`);
    }
  }
  if (!isRecord(parsed)) throw new Error(`${label} must be a JSON object.`);
  return parsed;
}

export function recurringOf(interval: (typeof intervals)[number]): JsonRecord {
  return interval === "one_time" ? {} : { recurring: { interval } };
}

export function apiPathOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a path").replace(/^https:\/\/api\.stripe\.com/i, "");
  const path = text.startsWith("/") ? text : `/${text}`;
  const versioned = /^\/v1(\/|$)/.test(path) ? path : `/v1${path}`;
  if (/[\s?#]/.test(versioned) || versioned.includes("..")) {
    throw new Error(
      `${text} is not a Stripe API path. Use one such as /v1/customers, and put the parameters in Parameters (JSON).`,
    );
  }
  return versioned;
}
