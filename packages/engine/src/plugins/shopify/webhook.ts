import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type EventFamily = "order" | "customer" | "product" | "inventory" | "other";

type EventChoice = { value: string; label: string; topic: string; family: EventFamily };

export const eventChoices = [
  { value: "order_created", label: "Order created", topic: "ORDERS_CREATE", family: "order" },
  { value: "order_paid", label: "Order paid", topic: "ORDERS_PAID", family: "order" },
  {
    value: "order_fulfilled",
    label: "Order fulfilled",
    topic: "ORDERS_FULFILLED",
    family: "order",
  },
  {
    value: "order_partially_fulfilled",
    label: "Order partially fulfilled",
    topic: "ORDERS_PARTIALLY_FULFILLED",
    family: "order",
  },
  {
    value: "order_cancelled",
    label: "Order cancelled",
    topic: "ORDERS_CANCELLED",
    family: "order",
  },
  { value: "order_updated", label: "Order updated", topic: "ORDERS_UPDATED", family: "order" },
  { value: "refund_created", label: "Refund created", topic: "REFUNDS_CREATE", family: "other" },
  {
    value: "fulfillment_created",
    label: "Fulfillment created",
    topic: "FULFILLMENTS_CREATE",
    family: "other",
  },
  {
    value: "fulfillment_updated",
    label: "Fulfillment updated",
    topic: "FULFILLMENTS_UPDATE",
    family: "other",
  },
  {
    value: "draft_order_created",
    label: "Draft order created",
    topic: "DRAFT_ORDERS_CREATE",
    family: "other",
  },
  {
    value: "checkout_started",
    label: "Checkout started",
    topic: "CHECKOUTS_CREATE",
    family: "other",
  },
  {
    value: "checkout_updated",
    label: "Checkout updated",
    topic: "CHECKOUTS_UPDATE",
    family: "other",
  },
  {
    value: "customer_created",
    label: "Customer created",
    topic: "CUSTOMERS_CREATE",
    family: "customer",
  },
  {
    value: "customer_updated",
    label: "Customer updated",
    topic: "CUSTOMERS_UPDATE",
    family: "customer",
  },
  {
    value: "customer_deleted",
    label: "Customer deleted",
    topic: "CUSTOMERS_DELETE",
    family: "other",
  },
  {
    value: "product_created",
    label: "Product created",
    topic: "PRODUCTS_CREATE",
    family: "product",
  },
  {
    value: "product_updated",
    label: "Product updated",
    topic: "PRODUCTS_UPDATE",
    family: "product",
  },
  {
    value: "product_deleted",
    label: "Product deleted",
    topic: "PRODUCTS_DELETE",
    family: "other",
  },
  {
    value: "inventory_changed",
    label: "Inventory level changed",
    topic: "INVENTORY_LEVELS_UPDATE",
    family: "inventory",
  },
] as const satisfies readonly EventChoice[];

export const customEvent = "custom";

export const eventValues = [
  ...eventChoices.map((choice) => choice.value),
  customEvent,
] as unknown as readonly [EventValue, ...EventValue[]];

export type EventValue = (typeof eventChoices)[number]["value"] | typeof customEvent;

const topicPattern = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

export function familyOf(event: EventValue): EventFamily {
  return eventChoices.find((choice) => choice.value === event)?.family ?? "other";
}

export function topicOf(event: EventValue, custom: JsonValue) {
  const choice = eventChoices.find((item) => item.value === event);
  if (choice) return choice.topic;
  const entered = textOf(custom).trim();
  if (!entered) throw new Error("Enter a webhook topic.");
  const topic = entered.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  if (!topicPattern.test(topic)) {
    throw new Error(
      `${entered} is not a webhook topic. Use a name from Shopify's list of topics, such as orders/edited or ORDERS_EDITED.`,
    );
  }
  return topic;
}

async function hmacOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(content)));
}

export async function signatureOf(secret: string, text: string) {
  return btoa(String.fromCharCode(...(await hmacOf(secret, text))));
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  secret: string,
) {
  const received = request.headers["x-shopify-hmac-sha256"];
  if (!received) return "The request has no Shopify signature.";
  return isSame(received, await signatureOf(secret, request.text))
    ? null
    : "The signature does not match the client secret of this plugin.";
}

function camelOf(key: string) {
  return key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

export function camelized(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(camelized);
  if (!isRecord(value)) return value;
  const shaped: JsonRecord = {};
  for (const [key, item] of Object.entries(value)) shaped[camelOf(key)] = camelized(item);
  return shaped;
}

function idOf(value: JsonValue | undefined) {
  if (typeof value === "number") return String(value);
  return stringOf(value);
}

export function eventPayloadOf(body: JsonValue, headers: Record<string, string>): JsonValue {
  if (!isRecord(body)) throw new Error("The request is not a Shopify event.");
  return {
    topic: headers["x-shopify-topic"] ?? null,
    webhookId: headers["x-shopify-webhook-id"] ?? null,
    eventId: headers["x-shopify-event-id"] ?? null,
    shop: headers["x-shopify-shop-domain"] ?? null,
    triggeredAt: headers["x-shopify-triggered-at"] ?? null,
    id: idOf(body.id),
    gid: stringOf(body.admin_graphql_api_id),
    data: camelized(body),
    payload: body,
  };
}
