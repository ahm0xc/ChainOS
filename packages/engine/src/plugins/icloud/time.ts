import { isTimeZone } from "../../schedule.ts";
import type { EventEndpoint } from "../calendar/input.ts";
import type { IcsProperty } from "./ics.ts";
import { propertyOf } from "./ics.ts";

// local is the wall-clock time counted as if it were UTC, except for utc where it is the real instant.
export type IcsMoment =
  | { kind: "date"; local: number }
  | { kind: "utc"; local: number }
  | { kind: "zoned"; local: number; zone: string }
  | { kind: "floating"; local: number; label: string | null };

export const dayMs = 86_400_000;

const momentPattern = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i;
const durationPattern = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i;
const offsetPattern = /(Z|[+-]\d{2}:\d{2})$/i;

const maxFormatters = 500;
const maxZoneLength = 64;
const maxDurationMs = 3660 * dayMs;

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterOf(zone: string) {
  const known = formatters.get(zone);
  if (known !== undefined) return known;
  if (zone.length > maxZoneLength) return null;
  const made = isTimeZone(zone)
    ? new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      })
    : null;
  if (formatters.size >= maxFormatters) formatters.clear();
  formatters.set(zone, made);
  return made;
}

export function isKnownZone(zone: string) {
  return formatterOf(zone) !== null;
}

export function wallOf(instant: number, zone: string) {
  const formatter = formatterOf(zone);
  if (!formatter) return instant;
  const parts = formatter.formatToParts(new Date(instant));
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

export function offsetAt(instant: number, zone: string) {
  return wallOf(instant, zone) - instant;
}

export function instantOfWall(wall: number, zone: string) {
  const first = wall - offsetAt(wall, zone);
  return wall - offsetAt(first, zone);
}

export function instantOf(moment: IcsMoment, fallbackZone: string | null) {
  if (moment.kind === "utc") return moment.local;
  if (moment.kind === "zoned") return instantOfWall(moment.local, moment.zone);
  return fallbackZone ? instantOfWall(moment.local, fallbackZone) : moment.local;
}

export function momentOf(value: string, params: Record<string, string>): IcsMoment | null {
  const match = momentPattern.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute, second, utc] = match;
  if (hour === undefined) {
    return { kind: "date", local: Date.UTC(Number(year), Number(month) - 1, Number(day)) };
  }
  const local = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  if (utc) return { kind: "utc", local };
  const zone = params.TZID ?? null;
  if (zone && isKnownZone(zone)) return { kind: "zoned", local, zone };
  return { kind: "floating", local, label: zone };
}

export function momentOfProperty(property: IcsProperty | null) {
  return property ? momentOf(property.value, property.params) : null;
}

export function momentsOfProperty(property: IcsProperty) {
  return property.value.split(",").flatMap((value) => {
    const moment = momentOf(value, property.params);
    return moment ? [moment] : [];
  });
}

function isoOf(ms: number) {
  return new Date(ms).toISOString().slice(0, 19);
}

function offsetTextOf(offset: number) {
  const minutes = Math.round(Math.abs(offset) / 60_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${offset < 0 ? "-" : "+"}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function formatMoment(moment: IcsMoment) {
  if (moment.kind === "date") return isoOf(moment.local).slice(0, 10);
  if (moment.kind === "utc") return `${isoOf(moment.local)}Z`;
  if (moment.kind === "floating") return isoOf(moment.local);
  const offset = moment.local - instantOfWall(moment.local, moment.zone);
  return `${isoOf(moment.local)}${offsetTextOf(offset)}`;
}

export function zoneLabelOf(moment: IcsMoment) {
  if (moment.kind === "zoned") return moment.zone;
  if (moment.kind === "utc") return "UTC";
  return moment.kind === "floating" ? moment.label : null;
}

function compactOf(ms: number) {
  return isoOf(ms).replace(/[-:]/g, "");
}

export function stampOf(ms: number) {
  return `${compactOf(ms)}Z`;
}

export function isoOfStamp(value: string | undefined) {
  const moment = value ? momentOf(value, {}) : null;
  return moment && moment.kind !== "date" ? `${isoOf(moment.local)}Z` : null;
}

export function momentProperty(name: string, moment: IcsMoment) {
  if (moment.kind === "date") {
    return propertyOf(name, compactOf(moment.local).slice(0, 8), { VALUE: "DATE" });
  }
  if (moment.kind === "utc") return propertyOf(name, stampOf(moment.local));
  const zone = moment.kind === "zoned" ? moment.zone : moment.label;
  return propertyOf(name, compactOf(moment.local), zone ? { TZID: zone } : {});
}

export function durationMsOf(value: string) {
  const match = durationPattern.exec(value.trim());
  if (!match) return null;
  const [, sign, weeks, days, hours, minutes, seconds] = match;
  const total =
    Number(weeks ?? 0) * 7 * dayMs +
    Number(days ?? 0) * dayMs +
    Number(hours ?? 0) * 3_600_000 +
    Number(minutes ?? 0) * 60_000 +
    Number(seconds ?? 0) * 1000;
  if (total > maxDurationMs) return null;
  return sign === "-" ? -total : total;
}

export function momentAfter(start: IcsMoment, durationMs: number): IcsMoment {
  if (start.kind !== "zoned") return { ...start, local: start.local + durationMs };
  const end = instantOfWall(start.local, start.zone) + durationMs;
  return { ...start, local: wallOf(end, start.zone) };
}

function wholeSeconds(ms: number) {
  return Math.floor(ms / 1000) * 1000;
}

export function momentOfEndpoint(endpoint: EventEndpoint): IcsMoment {
  if ("date" in endpoint) return { kind: "date", local: Date.parse(`${endpoint.date}T00:00:00Z`) };
  const zone = endpoint.timeZone ?? null;
  if (offsetPattern.test(endpoint.dateTime)) {
    const instant = wholeSeconds(Date.parse(endpoint.dateTime));
    return zone
      ? { kind: "zoned", local: wallOf(instant, zone), zone }
      : { kind: "utc", local: instant };
  }
  const local = wholeSeconds(Date.parse(`${endpoint.dateTime}Z`));
  return zone ? { kind: "zoned", local, zone } : { kind: "floating", local, label: null };
}
