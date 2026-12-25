import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type ResourceKind = keyof typeof resources;

export type OrderRef = { gid: string } | { name: string };

export type CustomerRef = { gid: string } | { email: string } | { phone: string };

export type ProductRef = { gid: string } | { handle: string };

export type VariantRef = { gid: string; isCertain: boolean } | { sku: string };

export const resources = {
  order: { type: "Order", path: "orders", label: "an order" },
  customer: { type: "Customer", path: "customers", label: "a customer" },
  product: { type: "Product", path: "products", label: "a product" },
  variant: { type: "ProductVariant", path: "variants", label: "a variant" },
  draft_order: { type: "DraftOrder", path: "draft_orders", label: "a draft order" },
  location: { type: "Location", path: "locations", label: "a location" },
} as const;

export const taggable = ["order", "customer", "product", "draft_order"] as const;

export const metafieldOwners = ["order", "customer", "product", "variant", "draft_order"] as const;

export const choices = ["no", "yes"] as const;

export const orders = ["newest", "oldest", "updated"] as const;

const gidPattern = /^gid:\/\/shopify\/([A-Za-z]+)\/(\d+)/;
const digitsPattern = /^\d+$/;
const handlePattern = /^[\p{L}\p{M}\p{N}]+(?:[-_][\p{L}\p{M}\p{N}]+)*$/u;
const storefrontProductPattern = /\/products\/([\p{L}\p{M}\p{N}%_-]+)/u;
const plainNumberPattern = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const groupedNumberPattern = /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/;
const singleGroupPattern = /^[+-]?[1-9]\d{0,2},\d{3}$/;
const phonePattern = /^\+?[\d\s().-]{6,}$/;
const skuPrefix = /^sku:\s*/i;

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

export function legacyIdOf(gid: string | null | undefined) {
  return gid ? (/\/(\d+)(?:\?.*)?$/.exec(gid)?.[1] ?? null) : null;
}

function foundGidOf(text: string, kind: ResourceKind) {
  const { type, path, label } = resources[kind];
  const gid = gidPattern.exec(text);
  if (gid) {
    if (gid[1] !== type) {
      throw new Error(`${text} is the ID of a ${gid[1]}, and this field needs ${label}.`);
    }
    return `gid://shopify/${type}/${gid[2]}`;
  }
  if (digitsPattern.test(text)) return `gid://shopify/${type}/${text}`;
  const fromUrl = new RegExp(`/${path}/(\\d+)`).exec(text)?.[1];
  return fromUrl ? `gid://shopify/${type}/${fromUrl}` : null;
}

export function gidOf(value: JsonValue | undefined, kind: ResourceKind) {
  const { label } = resources[kind];
  const text = requiredText(value, `the ID of ${label}`);
  const gid = foundGidOf(text, kind);
  if (!gid) {
    throw new Error(
      `${text} is not the ID of ${label}. Use the number from its address in the Shopify admin, the whole address, or an ID that starts with gid://shopify/.`,
    );
  }
  return gid;
}

export function orderRefOf(value: JsonValue | undefined): OrderRef {
  const text = requiredText(value, "an order");
  const gid = foundGidOf(text, "order");
  return gid ? { gid } : { name: text };
}

export function customerRefOf(value: JsonValue | undefined): CustomerRef {
  const text = requiredText(value, "a customer");
  if (text.includes("@") && !text.includes("/")) return { email: text.toLowerCase() };
  const gid = foundGidOf(text, "customer");
  if (gid) return { gid };
  if (phonePattern.test(text)) return { phone: text.replace(/[\s().-]/g, "") };
  throw new Error(
    `${text} is not a customer. Enter a customer ID, an email address or a phone number.`,
  );
}

function decodedPathPart(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function productRefOf(value: JsonValue | undefined): ProductRef {
  const text = requiredText(value, "a product");
  const gid = foundGidOf(text, "product");
  if (gid) return { gid };
  const fromUrl = storefrontProductPattern.exec(text)?.[1];
  const handle = fromUrl ? decodedPathPart(fromUrl) : text;
  if (!handlePattern.test(handle)) {
    throw new Error(
      `${text} is not a product. Enter a product ID, the address of the product, or its handle, such as blue-cotton-shirt.`,
    );
  }
  return { handle: handle.toLowerCase() };
}

// A SKU can be all digits, like a barcode, so a number is tried as a variant ID first and as
// a SKU when no variant has that ID. Starting it with sku: skips the first try.
export function variantRefOf(value: JsonValue | undefined): VariantRef {
  const text = requiredText(value, "a variant ID or SKU");
  if (skuPrefix.test(text)) {
    const sku = text.replace(skuPrefix, "").trim();
    if (!sku) throw new Error("Enter a SKU after sku:.");
    return { sku };
  }
  const isNumber = digitsPattern.test(text);
  const gid = foundGidOf(text, "variant");
  return gid ? { gid, isCertain: !isNumber } : { sku: text };
}

export function termOf(field: string, value: string) {
  return `${field}:"${value.replace(/["\\]/g, "\\$&")}"`;
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function timeOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(
      `${label} is not a date. Use a format like 2026-12-31 or 2026-12-31T00:00:00Z.`,
    );
  }
  return new Date(time).toISOString();
}

export function tagsOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value) ? value.map(textOf) : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
}

export function linesOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value) ? value.map(textOf) : textOf(value ?? "").split("\n");
  return parts.map((part) => part.trim()).filter(Boolean);
}

function numberFrom(value: JsonValue | undefined) {
  if (typeof value === "number") return value;
  const text = textOf(value ?? "").trim();
  if (groupedNumberPattern.test(text)) return Number(text.replace(/,/g, ""));
  return plainNumberPattern.test(text) ? Number(text) : Number.NaN;
}

export function amountOf(value: JsonValue | undefined, label: string) {
  if (isBlank(value)) return null;
  const isAmbiguous = typeof value === "string" && singleGroupPattern.test(value.trim());
  const number = isAmbiguous ? Number.NaN : numberFrom(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(
      `${label} must be a number that is zero or more, such as 19.99. Use a point for decimals and no comma.`,
    );
  }
  return String(Math.round(number * 1000) / 1000);
}

export function wholeNumberOf(value: JsonValue | undefined, label: string) {
  if (isBlank(value)) return null;
  const number = numberFrom(value);
  if (!Number.isInteger(number)) throw new Error(`${label} must be a whole number.`);
  return number;
}

export function percentOf(value: JsonValue | undefined, label: string) {
  const number = numberFrom(typeof value === "string" ? value.replace(/%/g, "") : value);
  if (!Number.isFinite(number) || number <= 0 || number > 100) {
    throw new Error(`${label} must be a number above 0 and up to 100.`);
  }
  return number / 100;
}

export function jsonRecordOf(value: JsonValue | undefined, label: string): JsonRecord | null {
  if (isBlank(value)) return null;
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

export function jsonListOf(value: JsonValue | undefined, label: string): JsonValue[] | null {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON.`);
    }
  }
  if (!Array.isArray(parsed)) throw new Error(`${label} must be a JSON list.`);
  return parsed;
}

export function withoutEmpty(fields: Record<string, JsonValue | null>): JsonRecord {
  const kept: JsonRecord = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) kept[name] = value;
  }
  return kept;
}
