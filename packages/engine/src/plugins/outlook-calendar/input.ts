import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { attendeesOf, dateOnlyOf, isBlank, nextDayOf, rfc3339Of } from "../calendar/input.ts";
import type { JsonRecord } from "../google/api.ts";

export type GraphTime = { dateTime: string; timeZone: string };

export function eventIdOf(value: JsonValue) {
  const id = textOf(value).trim();
  if (!id) throw new Error("Enter an event ID.");
  if (!/^[\w\-=+/.]+$/.test(id)) throw new Error(`${id} is not an Outlook event ID.`);
  return encodeURIComponent(id);
}

export function instantOf(value: JsonValue, label: string, timeZone: string | null) {
  const text = rfc3339Of(value, label, timeZone);
  return text ? new Date(Date.parse(text)).toISOString() : null;
}

export function requiredInstantOf(value: JsonValue, label: string, timeZone: string | null) {
  const instant = instantOf(value, label, timeZone);
  if (!instant) throw new Error(`Enter ${label}.`);
  return instant;
}

// Outlook only documents a short list of IANA zone names, so timed events are always sent as UTC.
export function graphTimeOf(instant: string): GraphTime {
  return { dateTime: instant.slice(0, 19), timeZone: "UTC" };
}

export function allDayRangeOf(start: JsonValue, end: JsonValue, timeZone: string | null) {
  const startDate = dateOnlyOf(start, "Start");
  const endDate = isBlank(end) ? nextDayOf(startDate) : dateOnlyOf(end, "End");
  if (endDate <= startDate) {
    throw new Error(
      "End must be after Start. The end of an all-day event is the day after its last day.",
    );
  }
  const zone = timeZone ?? "UTC";
  return {
    start: { dateTime: `${startDate}T00:00:00`, timeZone: zone },
    end: { dateTime: `${endDate}T00:00:00`, timeZone: zone },
  };
}

export function graphAttendeesOf(value: JsonValue): JsonRecord[] | null {
  const attendees = attendeesOf(value);
  if (!attendees) return null;
  return attendees.map((attendee) => ({
    emailAddress: {
      address: attendee.email,
      ...(attendee.displayName ? { name: attendee.displayName } : {}),
    },
    type: attendee.optional ? "optional" : "required",
  }));
}
