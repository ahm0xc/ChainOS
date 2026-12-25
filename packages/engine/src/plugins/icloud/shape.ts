import type { JsonValue } from "../../graph.ts";
import type { CalendarResource } from "./api.ts";
import type { IcsComponent, IcsProperty } from "./ics.ts";
import { eventsIn, parseCalendar, propertiesIn, propertyIn, unescapeText } from "./ics.ts";
import { expandRule, maxOccurrences, occurrenceCost, parseRule } from "./recurrence.ts";
import type { StepBudget } from "./recurrence.ts";
import type { IcsMoment } from "./time.ts";
import {
  dayMs,
  durationMsOf,
  formatMoment,
  instantOf,
  instantOfWall,
  isoOfStamp,
  momentAfter,
  momentOfProperty,
  momentsOfProperty,
  wallOf,
  zoneLabelOf,
} from "./time.ts";

type JsonRecord = { [key: string]: JsonValue };

export type Timing = { start: IcsMoment; durationMs: number };

export type ListedEvent = { details: JsonRecord; toEvent: () => JsonRecord; startsAt: number };

type EventSource = {
  component: IcsComponent;
  series: IcsComponent;
  calendarId: string;
  id: string;
  etag: string | null;
  timing: Timing | null;
};

type Range = { fromMs: number; untilMs: number; zone: string | null; budget: StepBudget };

const maxRules = 4;
const maxListedDates = 10_000;

const responseStatuses: Record<string, string> = {
  "NEEDS-ACTION": "needsAction",
  ACCEPTED: "accepted",
  DECLINED: "declined",
  TENTATIVE: "tentative",
  DELEGATED: "delegated",
};

const recurrenceNames = ["RRULE", "EXRULE", "RDATE", "EXDATE"];

function textIn(component: IcsComponent, name: string) {
  const property = propertyIn(component, name);
  return property ? unescapeText(property.value) : null;
}

function lowerIn(component: IcsComponent, name: string) {
  return propertyIn(component, name)?.value.trim().toLowerCase() || null;
}

function emailOf(property: IcsProperty) {
  const value = property.value.trim();
  if (/^mailto:/i.test(value)) return value.slice(7) || null;
  return property.params.EMAIL ?? null;
}

function organizerOf(component: IcsComponent): JsonValue {
  const property = propertyIn(component, "ORGANIZER");
  if (!property) return null;
  return { email: emailOf(property), name: property.params.CN ?? null };
}

function attendeeOf(property: IcsProperty): JsonRecord {
  const status = (property.params.PARTSTAT ?? "").toUpperCase();
  return {
    email: emailOf(property),
    name: property.params.CN ?? null,
    responseStatus: responseStatuses[status] ?? null,
    optional: (property.params.ROLE ?? "").toUpperCase() === "OPT-PARTICIPANT",
  };
}

export function timingOf(component: IcsComponent): Timing | null {
  const start = momentOfProperty(propertyIn(component, "DTSTART"));
  if (!start) return null;
  const end = momentOfProperty(propertyIn(component, "DTEND"));
  if (end) return { start, durationMs: instantOf(end, null) - instantOf(start, null) };
  const duration = durationMsOf(propertyIn(component, "DURATION")?.value ?? "");
  if (duration !== null) return { start, durationMs: duration };
  return { start, durationMs: start.kind === "date" ? dayMs : 0 };
}

export function isRecurring(component: IcsComponent) {
  return (
    propertyIn(component, "RRULE") !== null ||
    propertyIn(component, "RDATE") !== null ||
    propertyIn(component, "RECURRENCE-ID") !== null
  );
}

export function seriesOf(calendar: IcsComponent) {
  const events = eventsIn(calendar);
  return events.find((event) => !propertyIn(event, "RECURRENCE-ID")) ?? events[0] ?? null;
}

function timesOf(timing: Timing | null): JsonRecord {
  return {
    start: timing ? formatMoment(timing.start) : null,
    end: timing ? formatMoment(momentAfter(timing.start, timing.durationMs)) : null,
  };
}

export function eventOf(source: EventSource): JsonRecord {
  const { component, series, timing } = source;
  return {
    id: source.id,
    calendarId: source.calendarId,
    uid: propertyIn(component, "UID")?.value.trim() || null,
    summary: textIn(component, "SUMMARY"),
    description: textIn(component, "DESCRIPTION"),
    location: textIn(component, "LOCATION"),
    url: propertyIn(component, "URL")?.value.trim() || null,
    status: lowerIn(component, "STATUS"),
    allDay: timing?.start.kind === "date",
    ...timesOf(timing),
    timeZone: timing ? zoneLabelOf(timing.start) : null,
    created: isoOfStamp(propertyIn(component, "CREATED")?.value),
    updated: isoOfStamp(
      (propertyIn(component, "LAST-MODIFIED") ?? propertyIn(component, "DTSTAMP"))?.value,
    ),
    organizer: organizerOf(component),
    attendees: propertiesIn(component, "ATTENDEE").map(attendeeOf),
    recurrence: series.properties
      .filter((property) => recurrenceNames.includes(property.name))
      .map((property) => property.line),
    recurring: isRecurring(series) || isRecurring(component),
    transparency: lowerIn(component, "TRANSP"),
    etag: source.etag,
    unexpandedSeries: false,
  };
}

export function eventOfResource(resource: CalendarResource, calendarId: string) {
  const calendar = parseCalendar(resource.data);
  const series = calendar ? seriesOf(calendar) : null;
  if (!series) throw new Error(`The event ${resource.id} has no readable event data.`);
  return eventOf({
    component: series,
    series,
    calendarId,
    id: resource.id,
    etag: resource.etag,
    timing: timingOf(series),
  });
}

// Puts a moment on the series' own clock, so exceptions written in UTC still match its occurrences.
function localIn(moment: IcsMoment, frame: IcsMoment) {
  if (frame.kind === "zoned" && moment.kind === "utc") return wallOf(moment.local, frame.zone);
  if (frame.kind === "zoned" && moment.kind === "zoned" && moment.zone !== frame.zone) {
    return wallOf(instantOfWall(moment.local, moment.zone), frame.zone);
  }
  if (frame.kind === "utc" && moment.kind === "zoned") {
    return instantOfWall(moment.local, moment.zone);
  }
  return moment.local;
}

function overlaps(timing: Timing, range: Range) {
  const startsAt = instantOf(timing.start, range.zone);
  if (startsAt >= range.untilMs) return false;
  return startsAt >= range.fromMs || startsAt + timing.durationMs > range.fromMs;
}

function datesIn(series: IcsComponent, name: string) {
  const moments: IcsMoment[] = [];
  for (const property of propertiesIn(series, name)) {
    for (const moment of momentsOfProperty(property)) {
      if (moments.length >= maxListedDates) return { moments, isComplete: false };
      moments.push(moment);
    }
  }
  return { moments, isComplete: true };
}

function isNear(moment: IcsMoment, timing: Timing, range: Range) {
  const earliest = range.fromMs - Math.max(0, timing.durationMs) - 2 * dayMs;
  return moment.local >= earliest && moment.local <= range.untilMs + 2 * dayMs;
}

function occurrenceStartsOf(series: IcsComponent, timing: Timing, range: Range) {
  const starts = new Set<number>();
  let isComplete = true;
  const rules = propertiesIn(series, "RRULE");
  if (rules.length > maxRules) return null;
  for (const property of rules) {
    const rule = parseRule(property.value);
    if (!rule) return null;
    const expansion = expandRule({
      rule,
      start: timing.start,
      durationMs: timing.durationMs,
      fromMs: range.fromMs,
      untilMs: range.untilMs,
      fallbackZone: range.zone,
      budget: range.budget,
    });
    for (const start of expansion.starts) starts.add(start);
    isComplete &&= expansion.isComplete;
  }
  const added = datesIn(series, "RDATE");
  isComplete &&= added.isComplete;
  const nearby = added.moments.filter((moment) => isNear(moment, timing, range));
  for (const [index, moment] of [timing.start, ...nearby].entries()) {
    const isOverBudget = index > 0 && range.budget.steps < 0;
    if (isOverBudget || starts.size >= maxOccurrences) return { starts, isComplete: false };
    const local = localIn(moment, timing.start);
    if (overlaps({ start: { ...timing.start, local }, durationMs: timing.durationMs }, range)) {
      starts.add(local);
      if (index > 0) range.budget.steps -= occurrenceCost;
    }
  }
  return { starts, isComplete };
}

export function eventsOfResource(
  resource: CalendarResource,
  calendarId: string,
  range: Range,
  expand: boolean,
): { events: ListedEvent[]; isComplete: boolean } {
  const calendar = parseCalendar(resource.data);
  const series = calendar ? seriesOf(calendar) : null;
  if (!calendar || !series) return { events: [], isComplete: true };
  const base = { series, calendarId, id: resource.id, etag: resource.etag };
  const listed = (
    component: IcsComponent,
    timing: Timing | null,
    unexpandedSeries = false,
  ): ListedEvent => {
    const event = { ...eventOf({ ...base, component, timing }), unexpandedSeries };
    return {
      details: event,
      toEvent: () => event,
      startsAt: timing ? instantOf(timing.start, range.zone) : 0,
    };
  };
  const timing = timingOf(series);
  const repeats = propertyIn(series, "RRULE") !== null || propertyIn(series, "RDATE") !== null;
  if (!timing || !expand || !repeats) {
    return { events: [listed(series, timing)], isComplete: true };
  }
  const expansion = occurrenceStartsOf(series, timing, range);
  if (!expansion) return { events: [listed(series, timing, true)], isComplete: false };
  const overrides = eventsIn(calendar).filter((event) => event !== series);
  const skipped = new Set<number>();
  const removed = datesIn(series, "EXDATE");
  for (const moment of removed.moments) {
    if (isNear(moment, timing, range)) skipped.add(localIn(moment, timing.start));
  }
  const events: ListedEvent[] = [];
  for (const override of overrides) {
    const original = momentOfProperty(propertyIn(override, "RECURRENCE-ID"));
    if (original) skipped.add(localIn(original, timing.start));
    const moved = timingOf(override);
    if (moved && overlaps(moved, range)) events.push(listed(override, moved));
  }
  const details = eventOf({ ...base, component: series, timing });
  for (const local of expansion.starts) {
    if (skipped.has(local)) continue;
    const start = { ...timing.start, local };
    events.push({
      details,
      toEvent: () => ({ ...details, ...timesOf({ start, durationMs: timing.durationMs }) }),
      startsAt: instantOf(start, range.zone),
    });
  }
  return { events, isComplete: expansion.isComplete && removed.isComplete };
}
