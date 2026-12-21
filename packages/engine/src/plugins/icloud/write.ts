import type { IcsComponent } from "./ics.ts";
import {
  escapeText,
  eventsIn,
  parseLine,
  propertyIn,
  propertyOf,
  removeProperties,
  setProperty,
} from "./ics.ts";
import type { IcsMoment } from "./time.ts";
import {
  dayMs,
  instantOf,
  isKnownZone,
  momentOfProperty,
  momentProperty,
  offsetAt,
  stampOf,
} from "./time.ts";

export type EventChanges = {
  summary?: string;
  description?: string;
  location?: string;
  url?: string;
  transparency?: "OPAQUE" | "TRANSPARENT";
  start?: IcsMoment;
  end?: IcsMoment;
};

type Transition = { at: number; from: number; to: number };

const productId = "-//ChainOS//iCloud Calendar//EN";
const zoneYearsBefore = 1;
const zoneYearsAfter = 10;
const zoneProbeStepMs = 7 * dayMs;

function transitionsOf(zone: string, fromMs: number, untilMs: number) {
  const transitions: Transition[] = [];
  let cursor = fromMs;
  let offset = offsetAt(cursor, zone);
  while (cursor < untilMs) {
    const next = Math.min(cursor + zoneProbeStepMs, untilMs);
    const nextOffset = offsetAt(next, zone);
    if (nextOffset !== offset) {
      let low = cursor;
      let high = next;
      while (high - low > 1000) {
        const middle = low + Math.floor((high - low) / 2000) * 1000;
        if (offsetAt(middle, zone) === offset) low = middle;
        else high = middle;
      }
      transitions.push({ at: high, from: offset, to: nextOffset });
    }
    cursor = next;
    offset = nextOffset;
  }
  return transitions;
}

function offsetValueOf(offset: number) {
  const minutes = Math.round(Math.abs(offset) / 60_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${offset < 0 ? "-" : "+"}${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}`;
}

function observanceOf(wallStart: number, from: number, to: number): IcsComponent {
  return {
    name: to > from ? "DAYLIGHT" : "STANDARD",
    properties: [
      propertyOf("DTSTART", stampOf(wallStart).slice(0, 15)),
      propertyOf("TZOFFSETFROM", offsetValueOf(from)),
      propertyOf("TZOFFSETTO", offsetValueOf(to)),
    ],
    components: [],
  };
}

// iCloud knows IANA zone names, but a calendar object that names a zone must also define it to be valid.
function zoneComponentOf(zone: string, year: number): IcsComponent {
  const fromMs = Date.UTC(year - zoneYearsBefore, 0, 1);
  const untilMs = Date.UTC(year + zoneYearsAfter, 0, 1);
  const initial = offsetAt(fromMs, zone);
  return {
    name: "VTIMEZONE",
    properties: [propertyOf("TZID", zone)],
    components: [
      observanceOf(0, initial, initial),
      ...transitionsOf(zone, fromMs, untilMs).map((item) =>
        observanceOf(item.at + item.from, item.from, item.to),
      ),
    ],
  };
}

function ensureTimeZones(calendar: IcsComponent) {
  const defined = new Set(
    calendar.components
      .filter((component) => component.name === "VTIMEZONE")
      .map((component) => propertyIn(component, "TZID")?.value.trim() ?? ""),
  );
  const added: IcsComponent[] = [];
  for (const event of eventsIn(calendar)) {
    for (const name of ["DTSTART", "DTEND"]) {
      const moment = momentOfProperty(propertyIn(event, name));
      if (moment?.kind !== "zoned" || defined.has(moment.zone) || !isKnownZone(moment.zone)) {
        continue;
      }
      defined.add(moment.zone);
      added.push(zoneComponentOf(moment.zone, new Date(moment.local).getUTCFullYear()));
    }
  }
  calendar.components = [...added, ...calendar.components];
}

function assertOrdered(start: IcsMoment | null, end: IcsMoment | null) {
  if (!start || !end) return;
  if ((start.kind === "date") !== (end.kind === "date")) {
    throw new Error("Enter both Start and End when switching between timed and all-day.");
  }
  if (instantOf(end, null) <= instantOf(start, null)) {
    throw new Error(
      start.kind === "date"
        ? "End date must be after Start date (the end date of an all-day event is exclusive)."
        : "End time must be after Start time.",
    );
  }
}

function applyTimes(event: IcsComponent, changes: EventChanges) {
  if (!changes.start && !changes.end) return;
  const start = changes.start ?? momentOfProperty(propertyIn(event, "DTSTART"));
  const end = changes.end ?? momentOfProperty(propertyIn(event, "DTEND"));
  assertOrdered(start, end);
  if (changes.start) setProperty(event, momentProperty("DTSTART", changes.start));
  if (changes.end) {
    removeProperties(event, "DURATION");
    setProperty(event, momentProperty("DTEND", changes.end));
  }
}

export function applyChanges(
  calendar: IcsComponent,
  event: IcsComponent,
  changes: EventChanges,
  now: number,
) {
  if (changes.summary !== undefined) {
    setProperty(event, propertyOf("SUMMARY", escapeText(changes.summary)));
  }
  if (changes.description !== undefined) {
    setProperty(event, propertyOf("DESCRIPTION", escapeText(changes.description)));
  }
  if (changes.location !== undefined) {
    setProperty(event, propertyOf("LOCATION", escapeText(changes.location)));
  }
  if (changes.url !== undefined) setProperty(event, propertyOf("URL", changes.url));
  if (changes.transparency) setProperty(event, propertyOf("TRANSP", changes.transparency));
  applyTimes(event, changes);
  const sequence = Number(propertyIn(event, "SEQUENCE")?.value ?? -1);
  setProperty(event, propertyOf("SEQUENCE", String(Number.isInteger(sequence) ? sequence + 1 : 1)));
  setProperty(event, propertyOf("LAST-MODIFIED", stampOf(now)));
  setProperty(event, propertyOf("DTSTAMP", stampOf(now)));
  ensureTimeZones(calendar);
}

export function newCalendarOf(input: {
  uid: string;
  now: number;
  changes: EventChanges & { summary: string; start: IcsMoment; end: IcsMoment };
  recurrence: string[] | null;
}): IcsComponent {
  const event: IcsComponent = {
    name: "VEVENT",
    properties: [propertyOf("UID", input.uid), propertyOf("CREATED", stampOf(input.now))],
    components: [],
  };
  const calendar: IcsComponent = {
    name: "VCALENDAR",
    properties: [
      propertyOf("VERSION", "2.0"),
      propertyOf("PRODID", productId),
      propertyOf("CALSCALE", "GREGORIAN"),
    ],
    components: [event],
  };
  applyChanges(calendar, event, input.changes, input.now);
  for (const line of input.recurrence ?? []) event.properties.push(parseLine(line));
  return calendar;
}
