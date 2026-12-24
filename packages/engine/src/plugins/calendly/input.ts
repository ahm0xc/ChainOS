import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { apiBase, isRecord, maxListResults } from "./api.ts";

export const owners = ["user", "organization"] as const;

export const reschedules = ["include", "skip"] as const;

export const activeFilters = ["active", "inactive", "all"] as const;

export const eventStatuses = ["any", "active", "canceled"] as const;

export const orders = ["asc", "desc"] as const;

export const locationKinds = [
  "default",
  "physical",
  "outbound_call",
  "inbound_call",
  "zoom_conference",
  "google_conference",
  "microsoft_teams_conference",
  "gotomeeting_conference",
  "webex_conference",
  "ask_invitee",
  "custom",
] as const;

export const locationKindsWithValue: string[] = [
  "physical",
  "outbound_call",
  "ask_invitee",
  "custom",
];

const idPattern = /^[A-Za-z0-9_-]+$/;

const dayMs = 24 * 60 * 60 * 1000;

const leadMs = 60_000;

const maxGuests = 10;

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

function segmentsOf(text: string) {
  if (!text.startsWith(`${apiBase}/`)) return null;
  return text.slice(apiBase.length + 1).split("/");
}

function idIn(value: JsonValue | undefined, collection: string, label: string) {
  const text = requiredText(value, label);
  if (idPattern.test(text)) return text;
  const segments = segmentsOf(text);
  const [first, id] = segments ?? [];
  if (segments?.length === 2 && first === collection && id && idPattern.test(id)) return id;
  throw new Error(`${text} is not ${label}. Use its ID or its ${apiBase}/${collection}/ address.`);
}

export function eventIdOf(value: JsonValue | undefined) {
  return idIn(value, "scheduled_events", "an event");
}

export function eventTypeIdOf(value: JsonValue | undefined) {
  return idIn(value, "event_types", "an event type");
}

export function eventTypeUriOf(value: JsonValue | undefined) {
  return `${apiBase}/event_types/${eventTypeIdOf(value)}`;
}

export function noShowIdOf(value: JsonValue | undefined) {
  return idIn(value, "invitee_no_shows", "a no-show");
}

export function inviteeRefOf(invitee: JsonValue | undefined, event: JsonValue | undefined) {
  const text = requiredText(invitee, "an invitee");
  const segments = segmentsOf(text);
  if (segments) {
    const [events, eventId, invitees, inviteeId] = segments;
    if (
      segments.length === 4 &&
      events === "scheduled_events" &&
      invitees === "invitees" &&
      eventId &&
      inviteeId &&
      idPattern.test(eventId) &&
      idPattern.test(inviteeId)
    ) {
      return { eventId, inviteeId };
    }
  }
  if (!idPattern.test(text)) {
    throw new Error(`${text} is not an invitee. Use its ID or its full address.`);
  }
  if (isBlank(event)) {
    throw new Error("Enter the event of the invitee, or give the invitee's full address.");
  }
  return { eventId: eventIdOf(event), inviteeId: text };
}

export function inviteeUriOf(ref: { eventId: string; inviteeId: string }) {
  return `${apiBase}/scheduled_events/${ref.eventId}/invitees/${ref.inviteeId}`;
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
  if (isBlank(value)) return null;
  const time = Date.parse(textOf(value ?? "").trim());
  if (Number.isNaN(time)) {
    throw new Error(`${label} is not a date. Use a format like 2026-12-31T09:00:00Z.`);
  }
  return new Date(time).toISOString();
}

export function futureRangeOf(
  from: JsonValue | undefined,
  to: JsonValue | undefined,
  days: number,
) {
  const now = Date.now();
  const given = timeOf(from, "From");
  const start = given ? Date.parse(given) : now + leadMs;
  if (start <= now) throw new Error("From must be in the future.");
  const until = timeOf(to, "To");
  const end = until ? Date.parse(until) : start + Math.min(days, 7) * dayMs;
  if (end <= start) throw new Error("To must be after From.");
  if (end - start > days * dayMs) {
    throw new Error(`Calendly allows at most ${days} days between From and To.`);
  }
  return { start_time: new Date(start).toISOString(), end_time: new Date(end).toISOString() };
}

export function guestsOf(value: JsonValue | undefined) {
  const items = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  const guests = [...new Set(items.map((item) => item.trim()).filter(Boolean))];
  if (guests.length > maxGuests) throw new Error(`Add at most ${maxGuests} guests.`);
  return guests;
}

export function answersOf(value: JsonValue | undefined) {
  return (Array.isArray(value) ? value : []).flatMap((pair) => {
    if (!isRecord(pair)) return [];
    const question = textOf(pair.key ?? "").trim();
    const answer = textOf(pair.value ?? "").trim();
    return question && answer ? [{ question, answer }] : [];
  });
}
