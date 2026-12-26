import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, recordOf, stringOf } from "./api.ts";
import {
  refOf,
  shapeCheckoutSession,
  shapeCustomer,
  shapeInvoice,
  shapePaymentIntent,
  shapeRefund,
  shapeSubscription,
  timeOf,
} from "./shape.ts";

export const eventPresets = [
  "payment_succeeded",
  "payment_failed",
  "checkout_completed",
  "invoice_paid",
  "invoice_payment_failed",
  "subscription_created",
  "subscription_updated",
  "subscription_cancelled",
  "subscription_any",
  "customer_created",
  "charge_refunded",
  "dispute_created",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetEvents: Record<Exclude<EventPreset, "custom">, string[]> = {
  payment_succeeded: ["payment_intent.succeeded"],
  payment_failed: ["payment_intent.payment_failed"],
  checkout_completed: ["checkout.session.completed", "checkout.session.async_payment_succeeded"],
  invoice_paid: ["invoice.paid"],
  invoice_payment_failed: ["invoice.payment_failed"],
  subscription_created: ["customer.subscription.created"],
  subscription_updated: ["customer.subscription.updated"],
  subscription_cancelled: ["customer.subscription.deleted"],
  subscription_any: [
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
  ],
  customer_created: ["customer.created"],
  charge_refunded: ["charge.refunded"],
  dispute_created: ["charge.dispute.created"],
};

const eventPattern = /^[a-z0-9_]+(\.[a-z0-9_]+)+$/;

const toleranceSeconds = 5 * 60;

export async function signatureOf(secret: string, timestamp: string, text: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${text}`));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function signatureHeaderOf(header: string) {
  const parts = header.split(",").map((part) => part.trim().split("="));
  const timestamp = parts.find(([name]) => name === "t")?.[1] ?? null;
  const signatures = parts
    .filter(([name]) => name === "v1")
    .map(([, value]) => (value ?? "").toLowerCase());
  return { timestamp, signatures };
}

// Stripe signs the timestamp together with the body, so an old request cannot be sent again.
export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  secret: string | null,
  now = Date.now(),
) {
  if (!secret) return "The workflow has no signing secret. Turn it off and on again.";
  const header = request.headers["stripe-signature"];
  if (!header) return "The request has no Stripe signature.";
  const { timestamp, signatures } = signatureHeaderOf(header);
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    return "The Stripe signature cannot be read.";
  }
  const expected = await signatureOf(secret, timestamp, request.text);
  if (!signatures.some((signature) => isSame(signature, expected))) {
    return "The signature does not match the webhook this workflow set up.";
  }
  return Math.abs(now / 1000 - Number(timestamp)) > toleranceSeconds
    ? "The Stripe request is too old or from the future."
    : null;
}

export function eventTypesOf(preset: EventPreset, custom: JsonValue) {
  if (preset !== "custom") return presetEvents[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one event type.");
  const invalid = names.find((name) => name !== "*" && !eventPattern.test(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not a Stripe event type. Use names such as invoice.paid or customer.updated, one per line.`,
    );
  }
  return names.includes("*") ? ["*"] : [...new Set(names)];
}

export function isWanted(types: string[], body: JsonValue) {
  const type = isRecord(body) ? stringOf(body.type) : null;
  return type !== null && (types.includes("*") || types.includes(type));
}

export function eventPayloadOf(body: JsonValue): JsonValue {
  if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.object)) {
    throw new Error("The request is not a Stripe event.");
  }
  const object = body.data.object;
  const kind = stringOf(object.object);
  const previous = isRecord(body.data.previous_attributes) ? body.data.previous_attributes : null;
  return {
    id: stringOf(body.id),
    event: stringOf(body.type),
    kind,
    createdAt: timeOf(body.created),
    livemode: body.livemode === true,
    apiVersion: stringOf(body.api_version),
    customerId: kind === "customer" ? stringOf(object.id) : refOf(object.customer),
    customerEmail:
      stringOf(object.customer_email) ??
      stringOf(recordOf(object.customer_details).email) ??
      stringOf(object.receipt_email) ??
      (kind === "customer" ? stringOf(object.email) : null),
    customer: kind === "customer" ? shapeCustomer(object) : null,
    paymentIntent: kind === "payment_intent" ? shapePaymentIntent(object) : null,
    checkoutSession: kind === "checkout.session" ? shapeCheckoutSession(object) : null,
    invoice: kind === "invoice" ? shapeInvoice(object) : null,
    subscription: kind === "subscription" ? shapeSubscription(object) : null,
    refund: kind === "refund" ? shapeRefund(object) : null,
    object,
    changed: Object.keys(previous ?? {}),
    previous,
    payload: body,
  };
}
