import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isTimeZone } from "../../schedule.ts";
import { isRecord } from "../google/api.ts";

const dateOnlyPattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const dateTimePattern =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/i;
const emailPattern = /^[^\s@<>"',;()[\]]+@[^\s@<>"',;()[\].]+(?:\.[^\s@<>"',;()[\].]+)+$/;
const recurrencePrefixPattern = /^(RRULE|EXRULE|RDATE|EXDATE)([:;].+)$/i;

export const maxFreeBusyCalendars = 50;

export type AttendeeInput = {
  email: string;
  displayName?: string;
  optional?: boolean;
};

export type EventEndpoint = { date: string } | { dateTime: string; timeZone?: string };

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function requiredTextOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function optionalTextOf(value: JsonValue) {
  return isBlank(value) ? null : textOf(value).trim();
}

export function calendarIdOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) return "primary";
  if (/[\s/?\\]/.test(text)) {
    throw new Error(`${text} is not a calendar ID. Use "primary" or an ID from List Calendars.`);
  }
  return text;
}

export function eventIdOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter an event ID.");
  if (/[\s/?#\\]/.test(text)) {
    throw new Error(`${text} is not a Google Calendar event ID.`);
  }
  return text;
}

export function limitOf(value: JsonValue, max: number, fallback: number) {
  const text = textOf(value).trim();
  if (!text) return fallback;
  if (!/^\d+$/.test(text)) {
    throw new Error(`Max results must be a whole number from 1 to ${max}.`);
  }
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1 || count > max) {
    throw new Error(`Max results must be a whole number from 1 to ${max}.`);
  }
  return count;
}

export function timeZoneOf(value: JsonValue) {
  if (isBlank(value)) return null;
  const zone = textOf(value).trim();
  if (!isTimeZone(zone)) {
    throw new Error(`${zone} is not an IANA time zone, such as America/New_York or UTC.`);
  }
  return zone;
}

function isValidCalendarDate(year: number, month: number, day: number) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function parseDateOnly(text: string, label: string) {
  const match = dateOnlyPattern.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) {
    throw new Error(`${text} is not a valid calendar date for ${label}.`);
  }
  return { year, month, day, text };
}

function parseDateTime(text: string, label: string) {
  const match = dateTimePattern.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const fraction = match[7] ?? "";
  const rawOffset = match[8] ?? null;

  if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    throw new Error(`${text} is not a valid date and time for ${label}.`);
  }

  let offset: string | null = null;
  if (rawOffset) {
    if (rawOffset.toUpperCase() === "Z") {
      offset = "Z";
    } else {
      const [oh, om] = rawOffset.slice(1).split(":").map(Number);
      if (oh === undefined || om === undefined || oh > 14 || (oh === 14 && om > 0) || om > 59) {
        throw new Error(`${text} has an invalid time zone offset for ${label}.`);
      }
      offset = rawOffset;
    }
  }

  const pad = (n: number) => String(n).padStart(2, "0");
  const local = `${match[1]}-${match[2]}-${match[3]}T${pad(hour)}:${pad(minute)}:${pad(second)}${fraction}`;
  return { year, month, day, hour, minute, second, local, offset };
}

function zonedWallClockToUtc(
  parts: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  },
  timeZone: string,
) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const shownUtcOf = (ms: number) => {
    const formatted = formatter.formatToParts(new Date(ms));
    const part = (type: string) => Number(formatted.find((item) => item.type === type)?.value ?? 0);
    return Date.UTC(
      part("year"),
      part("month") - 1,
      part("day"),
      part("hour") % 24,
      part("minute"),
      part("second"),
    );
  };
  const guess = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const offset1 = shownUtcOf(guess) - guess;
  const candidate = guess - offset1;
  const offset2 = shownUtcOf(candidate) - candidate;
  return new Date(guess - offset2).toISOString();
}

export function dateOnlyOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  const parsed = parseDateOnly(text, label);
  if (!parsed) {
    throw new Error(`${label} (${text}) must be a date in YYYY-MM-DD format.`);
  }
  return parsed.text;
}

export function nextDayOf(dateText: string) {
  const match = dateOnlyPattern.exec(dateText);
  if (!match) throw new Error(`${dateText} is not a date in YYYY-MM-DD format.`);
  const next = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1));
  return next.toISOString().slice(0, 10);
}

export function rfc3339Of(value: JsonValue, label: string, timeZone: string | null) {
  if (isBlank(value)) return null;
  const text = textOf(value).trim();
  const dateOnly = parseDateOnly(text, label);
  if (dateOnly) {
    return timeZone
      ? zonedWallClockToUtc({ ...dateOnly, hour: 0, minute: 0, second: 0 }, timeZone)
      : `${dateOnly.text}T00:00:00Z`;
  }
  const parsed = parseDateTime(text, label);
  if (!parsed) {
    throw new Error(
      `${label} (${text}) is not a valid date or time. Use YYYY-MM-DD or YYYY-MM-DDTHH:MM:SSZ.`,
    );
  }
  if (parsed.offset) return `${parsed.local}${parsed.offset}`;
  if (!timeZone) {
    throw new Error(
      `${label} (${text}) needs a time zone offset such as Z or -05:00, or set Time zone.`,
    );
  }
  return zonedWallClockToUtc(parsed, timeZone);
}

export function eventEndpointOf(
  value: JsonValue,
  label: string,
  allDay: boolean,
  timeZone: string | null,
): EventEndpoint {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  if (allDay) {
    return { date: dateOnlyOf(text, label) };
  }
  const parsed = parseDateTime(text, label);
  if (!parsed) {
    throw new Error(
      `${label} (${text}) must be a date and time such as 2026-01-15T09:00:00Z or 2026-01-15T09:00.`,
    );
  }
  if (parsed.offset) {
    return {
      dateTime: `${parsed.local}${parsed.offset}`,
      ...(timeZone ? { timeZone } : {}),
    };
  }
  if (!timeZone) {
    throw new Error(
      `${label} (${text}) needs a time zone offset such as Z or -05:00, or set Time zone.`,
    );
  }
  return { dateTime: parsed.local, timeZone };
}

export function isDateOnlyValue(value: JsonValue) {
  return dateOnlyPattern.test(textOf(value).trim());
}

function splitAttendeeText(text: string) {
  const items: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    if ((ch === "," || ch === "\n") && !inQuotes) {
      if (current.trim()) items.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) items.push(current.trim());
  return items;
}

function parseAttendeeItem(item: string): AttendeeInput {
  const opening = item.endsWith(">") ? item.lastIndexOf("<") : -1;
  if (opening !== -1) {
    const rawName = item
      .slice(0, opening)
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .trim();
    const email = item.slice(opening + 1, -1).trim();
    if (!emailPattern.test(email)) {
      throw new Error(`${item} does not have a valid email address.`);
    }
    return rawName ? { email, displayName: rawName } : { email };
  }
  if (!emailPattern.test(item)) {
    throw new Error(`${item} is not a valid email address.`);
  }
  return { email: item };
}

function dedupeAttendees(list: AttendeeInput[]): AttendeeInput[] | null {
  const seen = new Set<string>();
  const unique: AttendeeInput[] = [];
  for (const entry of list) {
    const key = entry.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(entry);
  }
  return unique.length > 0 ? unique : null;
}

export function attendeesOf(value: JsonValue): AttendeeInput[] | null {
  if (isBlank(value)) return null;
  if (typeof value === "string" && value.trim().startsWith("[")) {
    let parsed: JsonValue;
    try {
      parsed = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error("Attendees is not valid JSON.");
    }
    if (!Array.isArray(parsed)) {
      throw new Error("Attendees JSON must be a list of email addresses or attendee objects.");
    }
    return attendeesOf(parsed);
  }
  if (Array.isArray(value)) {
    const list = value.flatMap((item): AttendeeInput[] => {
      if (isRecord(item)) {
        const email = typeof item.email === "string" ? item.email.trim() : "";
        if (!email || !emailPattern.test(email)) {
          throw new Error(`${email || "An attendee"} is not a valid email address.`);
        }
        return [
          {
            email,
            ...(typeof item.displayName === "string" && item.displayName.trim()
              ? { displayName: item.displayName.trim() }
              : {}),
            ...(typeof item.optional === "boolean" ? { optional: item.optional } : {}),
          },
        ];
      }
      const text = textOf(item).trim();
      return text ? [parseAttendeeItem(text)] : [];
    });
    return dedupeAttendees(list);
  }
  const list = splitAttendeeText(textOf(value)).map(parseAttendeeItem);
  return dedupeAttendees(list);
}

export function recurrenceOf(value: JsonValue): string[] | null {
  if (isBlank(value)) return null;
  const raw = Array.isArray(value)
    ? value.map((item) => textOf(item).trim()).filter(Boolean)
    : textOf(value)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
  if (raw.length === 0) return null;
  return raw.map((rule) => {
    const match = recurrencePrefixPattern.exec(rule);
    if (!match) {
      throw new Error(
        `Recurrence rule "${rule}" must start with RRULE, EXRULE, RDATE or EXDATE followed by : or ;, for example RRULE:FREQ=WEEKLY;COUNT=5.`,
      );
    }
    return `${(match[1] ?? "RRULE").toUpperCase()}${(match[2] ?? "").trim()}`;
  });
}

export function calendarIdsOf(value: JsonValue) {
  if (isBlank(value)) return ["primary"];
  const list = Array.isArray(value)
    ? value.map((item) => textOf(item).trim()).filter(Boolean)
    : textOf(value)
        .split(/[\n,]/)
        .map((item) => item.trim())
        .filter(Boolean);
  if (list.length === 0) return ["primary"];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of list) {
    const id = calendarIdOf(item);
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(id);
  }
  if (unique.length > maxFreeBusyCalendars) {
    throw new Error(`Check at most ${maxFreeBusyCalendars} calendars at once.`);
  }
  return unique;
}
