import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { graphRoot } from "../outlook/api.ts";
import { callCalendar, readScope } from "./api.ts";
import type { CalendarCall } from "./api.ts";

export const eventFilters = ["any", "created", "updated", "created_updated", "deleted"] as const;

export type EventFilter = (typeof eventFilters)[number];

export type Change = { changeType: string; eventId: string | null };

type Notification = Change & { subscriptionId: string | null; clientState: string };

type Subscription = { subscriptionId: string; expiresAt: string; clientState?: string };

const changeTypes: Record<EventFilter, string[]> = {
  any: ["created", "updated", "deleted"],
  created: ["created"],
  updated: ["updated"],
  created_updated: ["created", "updated"],
  deleted: ["deleted"],
};

const minute = 60_000;
const day = 24 * 60 * minute;
// Microsoft ends a calendar subscription after at most 10,080 minutes, so it is asked for six days
// and renewed once fewer than three are left, which leaves three days of hourly attempts.
const lifetimeMs = 6 * day;
const renewMarginMs = 3 * day;
const subscriptionsUrl = `${graphRoot}/subscriptions`;

export function changeTypesOf(filter: EventFilter) {
  return changeTypes[filter];
}

function hexOf(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newClientState() {
  return hexOf(crypto.getRandomValues(new Uint8Array(32)));
}

// Subscriptions made before each one got its own client state echo this value until they are replaced.
export async function sharedClientStateOf(installed: InstallValues | null | undefined) {
  const secret = installed?.clientSecret?.trim() ?? "";
  if (!secret) throw new Error("This plugin is not connected to Microsoft.");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode("chainos-outlook-calendar-webhook"),
  );
  return hexOf(new Uint8Array(signature));
}

export function isSameText(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function eventIdOf(item: JsonRecord) {
  const data = isRecord(item.resourceData) ? item.resourceData : {};
  if (typeof data.id === "string" && data.id) return data.id;
  const resource = typeof item.resource === "string" ? item.resource : "";
  const match = /\/events\/([^/]+)$/i.exec(resource);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function notificationsOf(body: JsonValue): Notification[] {
  const items = isRecord(body) && Array.isArray(body.value) ? body.value : [];
  return items.flatMap((item) =>
    isRecord(item) && typeof item.changeType === "string"
      ? [
          {
            changeType: item.changeType,
            eventId: eventIdOf(item),
            subscriptionId: typeof item.subscriptionId === "string" ? item.subscriptionId : null,
            clientState: typeof item.clientState === "string" ? item.clientState : "",
          },
        ]
      : [],
  );
}

export function changesOf(notifications: Notification[], filter: EventFilter) {
  const wanted = changeTypesOf(filter);
  const seen = new Set<string>();
  const changes: Change[] = [];
  for (const item of notifications) {
    const key = `${item.changeType}:${item.eventId}`;
    if (!wanted.includes(item.changeType) || seen.has(key)) continue;
    seen.add(key);
    changes.push({ changeType: item.changeType, eventId: item.eventId });
  }
  return changes;
}

function subscriptionOf(body: JsonValue): Subscription | null {
  if (!isRecord(body) || typeof body.id !== "string") return null;
  return {
    subscriptionId: body.id,
    expiresAt:
      typeof body.expirationDateTime === "string"
        ? body.expirationDateTime
        : new Date(Date.now() + lifetimeMs).toISOString(),
  };
}

function storedSubscriptionOf(state: JsonValue): Subscription | null {
  if (!isRecord(state) || typeof state.subscriptionId !== "string") return null;
  return {
    subscriptionId: state.subscriptionId,
    expiresAt: typeof state.expiresAt === "string" ? state.expiresAt : "",
    ...(typeof state.clientState === "string" ? { clientState: state.clientState } : {}),
  };
}

export async function trustedNotificationsOf(
  notifications: Notification[],
  state: JsonValue,
  installed: InstallValues | null | undefined,
) {
  const stored = storedSubscriptionOf(state);
  if (!stored) return [];
  const expected = stored.clientState ?? (await sharedClientStateOf(installed));
  return notifications.filter(
    (item) =>
      item.subscriptionId === stored.subscriptionId && isSameText(item.clientState, expected),
  );
}

function subscriptionUrlOf(subscriptionId: string) {
  return `${subscriptionsUrl}/${encodeURIComponent(subscriptionId)}`;
}

function expirationOf() {
  return new Date(Date.now() + lifetimeMs).toISOString();
}

function isPublicHttps(webhookUrl: string) {
  try {
    const url = new URL(webhookUrl);
    return url.protocol === "https:" && url.hostname !== "localhost";
  } catch {
    return false;
  }
}

export async function subscribe(call: CalendarCall, filter: EventFilter, webhookUrl: string) {
  const unreachable = `Microsoft has to reach ChainOS at ${webhookUrl} to deliver calendar events, so this trigger needs a public HTTPS address.`;
  if (!isPublicHttps(webhookUrl)) throw new Error(unreachable);
  const clientState = newClientState();
  let created: JsonValue;
  try {
    created = await callCalendar({
      ...call,
      scope: readScope,
      request: {
        method: "POST",
        url: subscriptionsUrl,
        json: {
          changeType: changeTypesOf(filter).join(","),
          notificationUrl: webhookUrl,
          resource: "me/events",
          expirationDateTime: expirationOf(),
          clientState,
        },
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw /validation/i.test(message) ? new Error(`${unreachable} ${message}`) : error;
  }
  const subscription = subscriptionOf(created);
  if (!subscription) throw new Error("Microsoft did not return the subscription it created.");
  return { ...subscription, clientState };
}

export async function renewSubscription(
  call: CalendarCall,
  state: JsonValue,
  filter: EventFilter,
  webhookUrl: string,
) {
  const stored = storedSubscriptionOf(state);
  if (stored) {
    const remaining = Date.parse(stored.expiresAt) - Date.now();
    if (remaining > renewMarginMs) return undefined;
    // Microsoft cannot change the client state of a subscription, so a shared one is replaced.
    if (!stored.clientState) {
      const replacement = await subscribe(call, filter, webhookUrl).catch(() => null);
      if (replacement) {
        await unsubscribe(call, state).catch(() => undefined);
        return replacement;
      }
    }
    const renewed = await callCalendar({
      ...call,
      scope: readScope,
      allowMissing: true,
      request: {
        method: "PATCH",
        url: subscriptionUrlOf(stored.subscriptionId),
        json: { expirationDateTime: expirationOf() },
      },
    });
    const subscription = subscriptionOf(renewed);
    if (subscription) {
      const { clientState } = stored;
      return clientState ? { ...subscription, clientState } : subscription;
    }
  }
  return subscribe(call, filter, webhookUrl);
}

export async function unsubscribe(call: CalendarCall, state: JsonValue) {
  const stored = storedSubscriptionOf(state);
  if (!stored) return;
  await callCalendar({
    ...call,
    scope: readScope,
    allowMissing: true,
    request: { method: "DELETE", url: subscriptionUrlOf(stored.subscriptionId) },
  });
}
