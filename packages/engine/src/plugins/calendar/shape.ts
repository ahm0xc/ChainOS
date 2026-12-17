import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

export function itemsOf(body: JsonValue) {
  const items = recordOf(body).items;
  return Array.isArray(items) ? items : [];
}

export function hasMoreOf(body: JsonValue) {
  return typeof recordOf(body).nextPageToken === "string";
}

function personOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    email: stringOf(value.email),
    displayName: stringOf(value.displayName),
    self: value.self === true,
  };
}

function attendeeOf(value: JsonValue): JsonRecord | null {
  if (!isRecord(value)) return null;
  return {
    email: stringOf(value.email),
    displayName: stringOf(value.displayName),
    responseStatus: stringOf(value.responseStatus),
    organizer: value.organizer === true,
    optional: value.optional === true,
    self: value.self === true,
    comment: stringOf(value.comment),
  };
}

function meetLinkOf(record: JsonRecord) {
  const conference = recordOf(record.conferenceData);
  const entryPoints = Array.isArray(conference.entryPoints) ? conference.entryPoints : [];
  for (const point of entryPoints) {
    if (isRecord(point) && point.entryPointType === "video" && typeof point.uri === "string") {
      return point.uri;
    }
  }
  return stringOf(record.hangoutLink);
}

export function calendarOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  return {
    id: stringOf(record.id),
    summary: stringOf(record.summary),
    description: stringOf(record.description),
    location: stringOf(record.location),
    timeZone: stringOf(record.timeZone),
  };
}

export function calendarEntryOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  return {
    ...calendarOf(record),
    primary: record.primary === true,
    accessRole: stringOf(record.accessRole),
    backgroundColor: stringOf(record.backgroundColor),
    foregroundColor: stringOf(record.foregroundColor),
    selected: record.selected === true,
    hidden: record.hidden === true,
  };
}

export function eventOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  const start = recordOf(record.start);
  const end = recordOf(record.end);
  const attendees = Array.isArray(record.attendees)
    ? record.attendees.flatMap((entry) => {
        const shaped = attendeeOf(entry);
        return shaped ? [shaped] : [];
      })
    : [];
  const recurrence = Array.isArray(record.recurrence)
    ? record.recurrence.filter((rule): rule is string => typeof rule === "string")
    : [];
  return {
    id: stringOf(record.id),
    status: stringOf(record.status),
    summary: stringOf(record.summary),
    description: stringOf(record.description),
    location: stringOf(record.location),
    htmlLink: stringOf(record.htmlLink),
    hangoutLink: stringOf(record.hangoutLink),
    meetLink: meetLinkOf(record),
    allDay: typeof start.date === "string" && typeof start.dateTime !== "string",
    start: stringOf(start.dateTime) ?? stringOf(start.date),
    end: stringOf(end.dateTime) ?? stringOf(end.date),
    timeZone: stringOf(start.timeZone) ?? stringOf(end.timeZone),
    created: stringOf(record.created),
    updated: stringOf(record.updated),
    creator: personOf(record.creator),
    organizer: personOf(record.organizer),
    attendees,
    recurrence,
    recurringEventId: stringOf(record.recurringEventId),
    visibility: stringOf(record.visibility),
    transparency: stringOf(record.transparency),
    iCalUID: stringOf(record.iCalUID),
  };
}
