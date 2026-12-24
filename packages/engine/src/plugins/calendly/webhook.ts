import type { JsonValue } from "../../graph.ts";
import type { WebhookHookContext, WebhookParseResult, WebhookRequest } from "../contract.ts";
import { newWebhookSecret, savedSecretOf } from "../webhook-secret.ts";
import {
  accountOf,
  apiBase,
  failureMessageOf,
  isRecord,
  listAll,
  listOf,
  recordOf,
  requestCalendly,
  stringOf,
} from "./api.ts";
import type { CalendlyCall, JsonRecord } from "./api.ts";
import { eventTypeIdOf, isBlank } from "./input.ts";
import type { owners, reschedules } from "./input.ts";
import { idFromUri, meetingOf, submissionOf } from "./shape.ts";

export type CalendlyEvent =
  | "invitee.created"
  | "invitee.canceled"
  | "invitee_no_show.created"
  | "routing_form_submission.created";

type Owner = (typeof owners)[number];

const toleranceSeconds = 180;

async function hmacHexOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(content)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function signatureOf(secret: string, text: string, timestamp: number) {
  return `t=${timestamp},v1=${await hmacHexOf(secret, `${timestamp}.${text}`)}`;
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
  const header = request.headers["calendly-webhook-signature"];
  if (!header) return "The request has no Calendly signature.";
  const parts = new Map(
    header.split(",").map((part) => {
      const [name = "", value = ""] = part.split("=");
      return [name.trim(), value.trim()];
    }),
  );
  const timestamp = parts.get("t") ?? "";
  const received = parts.get("v1") ?? "";
  const expected = await hmacHexOf(secret, `${timestamp}.${request.text}`);
  if (!/^\d+$/.test(timestamp) || !isSame(received, expected)) {
    return "The signature does not match the webhook this workflow set up.";
  }
  return Math.abs(Date.now() / 1000 - Number(timestamp)) > toleranceSeconds
    ? "The signature is too old."
    : null;
}

function answerOf(status: number, body: JsonRecord): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

export async function parseDelivery(
  request: WebhookRequest,
  state: JsonValue | undefined,
  expected: CalendlyEvent,
  payloadOf: (payload: JsonRecord, body: JsonValue) => JsonValue | string,
): Promise<WebhookParseResult> {
  const secret = savedSecretOf(state);
  if (!secret) return answerOf(401, { error: "This workflow has no Calendly webhook set up." });
  const rejection = await rejectionOf(request, secret);
  if (rejection) return answerOf(401, { error: rejection });
  const { body } = request;
  if (!isRecord(body) || body.event !== expected || !isRecord(body.payload)) {
    return answerOf(200, { ignored: "This is not an event the trigger listens for." });
  }
  const payload = payloadOf(body.payload, body);
  return typeof payload === "string" ? answerOf(200, { ignored: payload }) : { payload };
}

export function meetingPayloadOf(filters: {
  eventType: JsonValue;
  reschedules?: (typeof reschedules)[number];
}) {
  return (payload: JsonRecord, body: JsonValue) => {
    const event = recordOf(payload.scheduled_event);
    if (!isBlank(filters.eventType)) {
      if (idFromUri(event.event_type) !== eventTypeIdOf(filters.eventType)) {
        return "The meeting is of another event type.";
      }
    }
    const isReschedule = payload.rescheduled === true || Boolean(payload.old_invitee);
    if (isReschedule && filters.reschedules === "skip") return "The meeting was rescheduled.";
    return meetingOf(payload, payload.scheduled_event, isReschedule, body);
  };
}

export function submissionPayloadOf(payload: JsonRecord, body: JsonValue) {
  return submissionOf(payload, body);
}

function callOf({ http, installed, signal }: WebhookHookContext<unknown>): CalendlyCall {
  return { http, values: installed, signal };
}

function refusalOf(event: CalendlyEvent, message: string) {
  if (/upgrade|paid/i.test(message)) {
    const instead =
      event === "routing_form_submission.created"
        ? "Routing forms need a paid plan that includes them."
        : "On a free plan, use the New Meeting trigger, which checks for bookings instead.";
    return `Calendly needs a paid plan for this webhook. ${instead}`;
  }
  return `Calendly did not allow the webhook: ${message.replace(/\.+$/, "")}. The whole organization scope needs an organization owner or admin token.`;
}

export async function createSubscription(
  context: WebhookHookContext<unknown>,
  event: CalendlyEvent,
  owner: Owner,
) {
  const call = callOf(context);
  const account = await accountOf(call);
  const secret = newWebhookSecret();
  const holder = {
    organization: account.organization,
    scope: owner,
    ...(owner === "user" ? { user: account.uri } : {}),
  };
  const create = () =>
    requestCalendly(call, {
      method: "POST",
      url: `${apiBase}/webhook_subscriptions`,
      json: { url: context.webhookUrl, events: [event], ...holder, signing_key: secret },
      allowStatuses: [403, 409],
    });
  let response = await create();
  if (response.status === 409) {
    const { items } = await listAll(
      call,
      { url: `${apiBase}/webhook_subscriptions`, query: holder },
      Number.POSITIVE_INFINITY,
    );
    const existing = items.find((item) => recordOf(item).callback_url === context.webhookUrl);
    const id = idFromUri(recordOf(existing).uri);
    if (!id) {
      throw new Error(
        "Calendly already has a webhook for this address that could not be found. Delete it in Calendly and turn the workflow on again.",
      );
    }
    await deleteSubscription(call, id);
    response = await create();
  }
  if (response.status === 403 && listOf(recordOf(response.body).required_scopes).length === 0) {
    throw new Error(refusalOf(event, stringOf(recordOf(response.body).message) ?? "no permission"));
  }
  if (response.status >= 400) throw new Error(failureMessageOf(response));
  const subscription = stringOf(recordOf(recordOf(response.body).resource).uri);
  return { secret, subscription };
}

async function deleteSubscription(call: CalendlyCall, id: string) {
  await requestCalendly(call, {
    method: "DELETE",
    url: `${apiBase}/webhook_subscriptions/${encodeURIComponent(id)}`,
    allowStatuses: [404],
  });
}

export async function removeSubscription(
  context: WebhookHookContext<unknown> & { state: JsonValue },
) {
  const id = idFromUri(recordOf(context.state).subscription);
  if (id) await deleteSubscription(callOf(context), id);
}
