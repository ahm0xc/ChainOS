import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

export function listOf(body: JsonValue) {
  const items = recordOf(body).value;
  return Array.isArray(items) ? items : [];
}

function wallClockOf(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  return Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour") % 24,
    part("minute"),
    part("second"),
  );
}

export function zonedTextOf(ms: number, timeZone: string | null) {
  const whole = Math.floor(ms / 1000) * 1000;
  if (!timeZone) return new Date(whole).toISOString().replace(".000Z", "Z");
  const wall = wallClockOf(whole, timeZone);
  const offsetMinutes = Math.round((wall - whole) / 60_000);
  const size = Math.abs(offsetMinutes);
  const pad = (value: number) => String(value).padStart(2, "0");
  const offset = `${offsetMinutes < 0 ? "-" : "+"}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
  return `${new Date(wall).toISOString().slice(0, 19)}${offset}`;
}

export function timeOf(value: JsonValue | undefined, allDay: boolean, timeZone: string | null) {
  const dateTime = stringOf(recordOf(value).dateTime);
  if (!dateTime) return null;
  if (allDay) return dateTime.slice(0, 10);
  const zone = stringOf(recordOf(value).timeZone);
  if (zone && zone !== "UTC") return dateTime.slice(0, 19);
  const ms = Date.parse(`${dateTime.slice(0, 19)}Z`);
  return Number.isNaN(ms) ? null : zonedTextOf(ms, timeZone);
}

function personOf(value: JsonValue | undefined) {
  const address = recordOf(recordOf(value).emailAddress);
  return { email: stringOf(address.address), name: stringOf(address.name) };
}

function attendeeOf(value: JsonValue): JsonRecord[] {
  if (!isRecord(value)) return [];
  return [
    {
      ...personOf(value),
      type: stringOf(value.type),
      response: stringOf(recordOf(value.status).response),
    },
  ];
}

function descriptionOf(body: JsonValue | undefined) {
  const record = recordOf(body);
  return stringOf(record.contentType)?.toLowerCase() === "text" ? stringOf(record.content) : null;
}

export function eventOf(item: JsonValue, timeZone: string | null): JsonRecord {
  const record = recordOf(item);
  const allDay = record.isAllDay === true;
  return {
    id: stringOf(record.id),
    subject: stringOf(record.subject),
    preview: stringOf(record.bodyPreview),
    description: descriptionOf(record.body),
    location: stringOf(recordOf(record.location).displayName) || null,
    webLink: stringOf(record.webLink),
    onlineMeetingUrl:
      stringOf(recordOf(record.onlineMeeting).joinUrl) ?? stringOf(record.onlineMeetingUrl),
    allDay,
    start: timeOf(record.start, allDay, timeZone),
    end: timeOf(record.end, allDay, timeZone),
    createdAt: stringOf(record.createdDateTime),
    updatedAt: stringOf(record.lastModifiedDateTime),
    organizer: isRecord(record.organizer) ? personOf(record.organizer) : null,
    attendees: Array.isArray(record.attendees) ? record.attendees.flatMap(attendeeOf) : [],
    isOrganizer: record.isOrganizer === true,
    isCancelled: record.isCancelled === true,
    response: stringOf(recordOf(record.responseStatus).response),
    showAs: stringOf(record.showAs),
    sensitivity: stringOf(record.sensitivity),
    importance: stringOf(record.importance),
    categories: Array.isArray(record.categories)
      ? record.categories.filter((name): name is string => typeof name === "string")
      : [],
    type: stringOf(record.type),
    seriesMasterId: stringOf(record.seriesMasterId),
    iCalUId: stringOf(record.iCalUId),
    hasAttachments: record.hasAttachments === true,
  };
}

export function calendarOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  return {
    id: stringOf(record.id),
    name: stringOf(record.name),
    isDefault: record.isDefaultCalendar === true,
    canEdit: record.canEdit === true,
    color: stringOf(record.hexColor) || stringOf(record.color),
    owner: stringOf(recordOf(record.owner).address),
  };
}
