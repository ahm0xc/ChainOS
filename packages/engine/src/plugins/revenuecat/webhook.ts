import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord } from "./api.ts";

export const eventPresets = ["all", "purchases", "churn", "billing", "custom"] as const;

export const environments = ["both", "production", "sandbox"] as const;

const presetEvents: Record<Exclude<(typeof eventPresets)[number], "all" | "custom">, string[]> = {
  purchases: [
    "initial_purchase",
    "renewal",
    "non_renewing_purchase",
    "product_change",
    "uncancellation",
  ],
  churn: ["cancellation", "expiration"],
  billing: ["billing_issue"],
};

const eventTypePattern = /^[a-z][a-z_]*$/;

// Webhooks turned on before secrets were saved with them are signed with one derived from the
// API key.
export async function webhookHeaderOf(secretKey: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secretKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode("chainos-revenuecat-webhook"),
  );
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function isAuthorized(received: string | undefined, expected: string) {
  if (!received || received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export function eventTypesOf(preset: (typeof eventPresets)[number], custom: JsonValue) {
  if (preset === "all") return null;
  if (preset !== "custom") return presetEvents[preset];
  const types = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (types.length === 0) throw new Error("Enter at least one event type.");
  const invalid = types.find((type) => !eventTypePattern.test(type));
  if (invalid) {
    throw new Error(
      `${invalid} is not an event type. Use names such as initial_purchase or billing_issue, one per line.`,
    );
  }
  return [...new Set(types)];
}

function textValueOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

function numberValueOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function timeOf(value: JsonValue | undefined) {
  const milliseconds = numberValueOf(value);
  if (milliseconds === null) return null;
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function listOf(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

function attributesOf(value: JsonValue | undefined) {
  const attributes: Record<string, JsonValue> = {};
  if (!isRecord(value)) return attributes;
  for (const [name, attribute] of Object.entries(value)) {
    attributes[name] = isRecord(attribute) ? (attribute.value ?? null) : null;
  }
  return attributes;
}

function entitlementIdsOf(event: Record<string, JsonValue>) {
  const ids = listOf(event.entitlement_ids);
  if (ids.length > 0) return ids;
  const single = textValueOf(event.entitlement_id);
  return single ? [single] : [];
}

export function eventPayloadOf(body: JsonValue): JsonValue {
  const event = isRecord(body) && isRecord(body.event) ? body.event : null;
  if (!event) throw new Error("The request is not a RevenueCat event.");
  return {
    type: textValueOf(event.type),
    id: textValueOf(event.id),
    eventAt: timeOf(event.event_timestamp_ms),
    environment: textValueOf(event.environment),
    appUserId: textValueOf(event.app_user_id),
    originalAppUserId: textValueOf(event.original_app_user_id),
    aliases: listOf(event.aliases),
    productId: textValueOf(event.product_id),
    newProductId: textValueOf(event.new_product_id),
    entitlementIds: entitlementIdsOf(event),
    store: textValueOf(event.store),
    periodType: textValueOf(event.period_type),
    price: numberValueOf(event.price),
    priceInPurchasedCurrency: numberValueOf(event.price_in_purchased_currency),
    currency: textValueOf(event.currency),
    countryCode: textValueOf(event.country_code),
    purchasedAt: timeOf(event.purchased_at_ms),
    expiresAt: timeOf(event.expiration_at_ms),
    cancelReason: textValueOf(event.cancel_reason),
    presentedOfferingId: textValueOf(event.presented_offering_id),
    takehomePercentage: numberValueOf(event.takehome_percentage),
    commissionPercentage: numberValueOf(event.commission_percentage),
    taxPercentage: numberValueOf(event.tax_percentage),
    subscriberAttributes: attributesOf(event.subscriber_attributes),
    transactionId: textValueOf(event.transaction_id),
    originalTransactionId: textValueOf(event.original_transaction_id),
    appId: textValueOf(event.app_id),
    event,
  };
}
