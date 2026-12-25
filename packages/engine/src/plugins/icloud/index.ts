import { z } from "zod";

import {
  eventEndpointOf,
  isBlank,
  isDateOnlyValue,
  limitOf,
  nextDayOf,
  optionalTextOf,
  recurrenceOf,
  requiredTextOf,
  rfc3339Of,
  timeZoneOf,
} from "../calendar/input.ts";
import type { EventEndpoint } from "../calendar/input.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec } from "../contract.ts";
import type { ICloudCalendar } from "./api.ts";
import {
  calendarOf,
  eventIdOf,
  eventUrlOf,
  listCalendars,
  queryEvents,
  readEvent,
  sendDav,
} from "./api.ts";
import { parseCalendar, propertyIn, serializeCalendar } from "./ics.ts";
import { calendarsOutput, deleteEventOutput, eventOutput, eventsOutput } from "./outputs.ts";
import { icloudSamples } from "./samples.ts";
import { icloudSetup } from "./setup.ts";
import { eventOfResource, eventsOfResource, seriesOf } from "./shape.ts";
import { dayMs, momentOfEndpoint, momentOfProperty, stampOf } from "./time.ts";
import type { EventChanges } from "./write.ts";
import { applyChanges, newCalendarOf } from "./write.ts";

const maxListResults = 250;
const defaultRangeDays = 30;
const calendarType = "text/calendar; charset=utf-8";
const choices = ["no", "yes"] as const;

const calendarField: FieldSpec = {
  kind: "text",
  name: "calendar",
  label: "Calendar",
  placeholder: "Home",
  help: "The name of a calendar, or a calendar ID from List Calendars.",
};

const eventIdField: FieldSpec = {
  kind: "text",
  name: "eventId",
  label: "Event ID",
  placeholder: "{{ nodes.icloud_events_1.events[0].id }}",
  help: "The ID of the event, as returned by List Events or Create Event.",
};

const timeZoneField: FieldSpec = {
  kind: "timezone",
  name: "timeZone",
  label: "Time zone",
  help: "Optional IANA time zone. Used when Start or End has no offset such as Z or -05:00.",
};

const eventDocs =
  "{ id, calendarId, uid, summary, description, location, url, status, allDay, start, end, timeZone, created, updated, organizer, attendees, recurrence, recurring, transparency, etag, unexpandedSeries }. unexpandedSeries marks a repeating series listed once because its rule cannot be expanded; its start and end are those of the first occurrence, and hasMore is true.";

function assertWritable(calendar: ICloudCalendar) {
  if (calendar.readOnly) {
    throw new Error(`${calendar.name} is read-only for this Apple Account.`);
  }
}

function transparencyOf(showAs: "keep" | "busy" | "free") {
  if (showAs === "keep") return undefined;
  return showAs === "free" ? "TRANSPARENT" : "OPAQUE";
}

const maxListingSteps = 100_000;

function matchesQuery(event: Record<string, unknown>, query: string) {
  return [event.summary, event.description, event.location].some(
    (value) => typeof value === "string" && value.toLowerCase().includes(query),
  );
}

export const icloudPlugin = definePlugin({
  id: "icloud",
  name: "iCloud Calendar",
  description: "List calendars, and search, create, update and delete iCloud Calendar events.",
  icon: "Clock",
  hosts: ["*.icloud.com"],
  installs: {
    account: {
      label: "iCloud account",
      description: "List calendars, and search and manage events in one iCloud Calendar.",
      setupGuide: "/general/plugins/icloud/#set-up",
      setup: icloudSetup,
      fields: [
        {
          kind: "text",
          name: "appleId",
          label: "Apple Account email",
          placeholder: "jane.doe@icloud.com",
        },
        {
          kind: "secret",
          name: "password",
          label: "App-specific password",
          placeholder: "abcd-efgh-ijkl-mnop",
        },
      ],
      test: async ({ values, http, signal }) => {
        const calendars = await listCalendars({ http, installed: values, signal }, { fresh: true });
        const found = calendars.length === 1 ? "1 calendar" : `${calendars.length} calendars`;
        return `Connected as ${values.appleId?.trim()}. Found ${found}.`;
      },
    },
  },
  actions: {
    list_calendars: {
      label: "List Calendars",
      description: "List the calendars in the connected iCloud account.",
      keyPrefix: "icloud_calendars",
      install: "account",
      docs: {
        result:
          "{ calendars, count }. Each calendar is { id, name, color, readOnly, ctag }. ctag changes whenever anything in the calendar changes.",
      },
      output: calendarsOutput,
      sample: icloudSamples.list_calendars,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http, signal }) => {
        const calendars = (await listCalendars({ http, installed, signal })).map(
          ({ id, name, color, readOnly, ctag }) => ({ id, name, color, readOnly, ctag }),
        );
        return { output: { calendars, count: calendars.length } };
      },
    },
    list_events: {
      label: "List Events",
      description: "Search or list the events of a calendar in a time range.",
      keyPrefix: "icloud_events",
      install: "account",
      docs: {
        result: `{ events, count, hasMore, calendarId, calendarName, from, until }. Events are sorted by start time. Each event is ${eventDocs}`,
      },
      output: eventsOutput,
      sample: icloudSamples.list_events,
      config: z.object({
        calendar: z.json().default(""),
        query: z.json().default(""),
        timeMin: z.json().default(""),
        timeMax: z.json().default(""),
        timeZone: z.json().default(""),
        expandRecurring: z.enum(choices).default("yes"),
        maxResults: z.json().default("25"),
      }),
      fields: [
        calendarField,
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "Design review",
          help: "Optional. Keeps events whose title, notes or location contain this text.",
        },
        {
          kind: "text",
          name: "timeMin",
          label: "From",
          placeholder: "{{ today() }}",
          help: "Start of the range. YYYY-MM-DD or RFC3339 timestamp. Leave empty for now.",
        },
        {
          kind: "text",
          name: "timeMax",
          label: "Until",
          placeholder: "2026-02-01T00:00:00Z",
          help: `Exclusive end of the range. YYYY-MM-DD or RFC3339 timestamp. Leave empty for ${defaultRangeDays} days after From.`,
        },
        {
          ...timeZoneField,
          help: "Optional IANA time zone for YYYY-MM-DD or local bounds above, and for all-day events.",
        },
        {
          kind: "select",
          name: "expandRecurring",
          label: "Expand recurring events",
          options: [
            { value: "yes", label: "Yes, return each occurrence" },
            { value: "no", label: "No, return the series once" },
          ],
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "25",
          help: `From 1 to ${maxListResults}.`,
        },
      ],
      validate: (config) => (isBlank(config.calendar) ? "Enter a calendar name or ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const timeZone = timeZoneOf(config.timeZone);
        const from = rfc3339Of(config.timeMin, "From", timeZone);
        const until = rfc3339Of(config.timeMax, "Until", timeZone);
        const fromMs = from ? Date.parse(from) : Date.now();
        const untilMs = until ? Date.parse(until) : fromMs + defaultRangeDays * dayMs;
        if (untilMs <= fromMs) throw new Error("Until must be after From.");
        const limit = limitOf(config.maxResults, maxListResults, 25);
        const query = optionalTextOf(config.query)?.toLowerCase() ?? null;
        const calendar = await calendarOf(call, config.calendar);
        const resources = await queryEvents(call, calendar, {
          start: stampOf(fromMs),
          end: stampOf(untilMs),
        });
        const range = { fromMs, untilMs, zone: timeZone, budget: { steps: maxListingSteps } };
        const expand = config.expandRecurring === "yes";
        const listed = resources.map((resource) =>
          eventsOfResource(resource, calendar.id, range, expand),
        );
        const matched = listed
          .flatMap((item) => item.events)
          .filter((item) => query === null || matchesQuery(item.details, query))
          .sort((a, b) => a.startsAt - b.startsAt);
        const events = matched.slice(0, limit).map((item) => item.toEvent());
        return {
          output: {
            events,
            count: events.length,
            hasMore: matched.length > limit || listed.some((item) => !item.isComplete),
            calendarId: calendar.id,
            calendarName: calendar.name,
            from: new Date(fromMs).toISOString(),
            until: new Date(untilMs).toISOString(),
          },
        };
      },
    },
    get_event: {
      label: "Get Event",
      description: "Read the details of one calendar event.",
      keyPrefix: "icloud_get",
      install: "account",
      docs: { result: eventDocs },
      output: eventOutput,
      sample: icloudSamples.event,
      config: z.object({
        calendar: z.json().default(""),
        eventId: z.json().default(""),
      }),
      fields: [calendarField, eventIdField],
      validate: (config) => {
        if (isBlank(config.calendar)) return "Enter a calendar name or ID.";
        return isBlank(config.eventId) ? "Enter an event ID." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const eventId = eventIdOf(config.eventId);
        const calendar = await calendarOf(call, config.calendar);
        const resource = await readEvent(call, calendar, eventId);
        return { output: eventOfResource(resource, calendar.id) };
      },
    },
    create_event: {
      label: "Create Event",
      description: "Add a new timed or all-day event to a calendar.",
      keyPrefix: "icloud_create",
      install: "account",
      docs: { result: eventDocs },
      output: eventOutput,
      sample: icloudSamples.event,
      config: z.object({
        calendar: z.json().default(""),
        summary: z.json().default(""),
        allDay: z.enum(choices).default("no"),
        start: z.json().default(""),
        end: z.json().default(""),
        timeZone: z.json().default(""),
        description: z.json().default(""),
        location: z.json().default(""),
        url: z.json().default(""),
        showAs: z.enum(["busy", "free"]).default("busy"),
        recurrence: z.json().default(""),
      }),
      fields: [
        calendarField,
        { kind: "text", name: "summary", label: "Title", placeholder: "Project kickoff" },
        {
          kind: "select",
          name: "allDay",
          label: "All-day event",
          options: [
            { value: "no", label: "No, specific time" },
            { value: "yes", label: "Yes, all day" },
          ],
        },
        {
          kind: "text",
          name: "start",
          label: "Start",
          placeholder: "2026-01-15T09:00:00Z",
          help: "Date and time (2026-01-15T09:00:00Z, or 2026-01-15T09:00 with Time zone), or YYYY-MM-DD for all-day.",
        },
        {
          kind: "text",
          name: "end",
          label: "End",
          placeholder: "2026-01-15T10:00:00Z",
          help: "Required for timed events. For all-day events, exclusive YYYY-MM-DD (leave empty for a single day).",
        },
        timeZoneField,
        { kind: "textarea", name: "description", label: "Notes", rows: 4, help: "Optional." },
        {
          kind: "text",
          name: "location",
          label: "Location",
          placeholder: "Room 4B",
          help: "Optional.",
        },
        {
          kind: "text",
          name: "url",
          label: "URL",
          placeholder: "https://example.com/agenda",
          help: "Optional link shown on the event.",
        },
        {
          kind: "select",
          name: "showAs",
          label: "Show as",
          options: [
            { value: "busy", label: "Busy" },
            { value: "free", label: "Free" },
          ],
        },
        {
          kind: "textarea",
          name: "recurrence",
          label: "Recurrence",
          rows: 2,
          placeholder: "RRULE:FREQ=WEEKLY;COUNT=5",
          help: "Optional. One RRULE, RDATE or EXDATE per line. Timed repeating events require Time zone.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.calendar)) return "Enter a calendar name or ID.";
        if (isBlank(config.summary)) return "Enter an event title.";
        if (isBlank(config.start)) return "Enter a start date or time.";
        if (config.allDay !== "yes" && isBlank(config.end)) return "Enter an end time.";
        if (!isBlank(config.recurrence) && config.allDay !== "yes" && isBlank(config.timeZone)) {
          return "Set Time zone for a repeating timed event.";
        }
        return null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const summary = requiredTextOf(config.summary, "an event title");
        const allDay = config.allDay === "yes";
        const timeZone = timeZoneOf(config.timeZone);
        const recurrence = recurrenceOf(config.recurrence);
        if (recurrence && !allDay && !timeZone) {
          throw new Error("Set Time zone for a repeating timed event.");
        }
        const start = eventEndpointOf(config.start, "Start", allDay, timeZone);
        const end: EventEndpoint =
          allDay && isBlank(config.end) && "date" in start
            ? { date: nextDayOf(start.date) }
            : eventEndpointOf(config.end, "End", allDay, timeZone);
        const uid = crypto.randomUUID().toUpperCase();
        const data = serializeCalendar(
          newCalendarOf({
            uid,
            now: Date.now(),
            recurrence,
            changes: {
              summary,
              start: momentOfEndpoint(start),
              end: momentOfEndpoint(end),
              description: optionalTextOf(config.description) ?? undefined,
              location: optionalTextOf(config.location) ?? undefined,
              url: optionalTextOf(config.url) ?? undefined,
              transparency: transparencyOf(config.showAs),
            },
          }),
        );
        const calendar = await calendarOf(call, config.calendar);
        assertWritable(calendar);
        const response = await sendDav(call, {
          method: "PUT",
          url: eventUrlOf(calendar, uid),
          body: data,
          contentType: calendarType,
          headers: { "If-None-Match": "*" },
          missing: `the calendar ${calendar.name}`,
        });
        const etag = response.headers.etag ?? null;
        return { output: eventOfResource({ id: uid, etag, data }, calendar.id) };
      },
    },
    update_event: {
      label: "Update Event",
      description: "Change the title, time, location or notes of an event.",
      keyPrefix: "icloud_update",
      install: "account",
      docs: {
        result: `${eventDocs} Fields you leave empty keep their current value. Updating a repeating event changes the whole series.`,
      },
      output: eventOutput,
      sample: icloudSamples.event,
      config: z.object({
        calendar: z.json().default(""),
        eventId: z.json().default(""),
        summary: z.json().default(""),
        allDay: z.enum(["keep", "no", "yes"]).default("keep"),
        start: z.json().default(""),
        end: z.json().default(""),
        timeZone: z.json().default(""),
        description: z.json().default(""),
        location: z.json().default(""),
        url: z.json().default(""),
        showAs: z.enum(["keep", "busy", "free"]).default("keep"),
      }),
      fields: [
        calendarField,
        eventIdField,
        { kind: "text", name: "summary", label: "Title", help: "Optional." },
        {
          kind: "select",
          name: "allDay",
          label: "Event type",
          options: [
            { value: "keep", label: "Keep current" },
            { value: "no", label: "Timed event" },
            { value: "yes", label: "All-day event" },
          ],
        },
        {
          kind: "text",
          name: "start",
          label: "Start",
          placeholder: "2026-01-15T09:00:00Z",
          help: "Optional. Enter both Start and End when switching between timed and all-day.",
        },
        {
          kind: "text",
          name: "end",
          label: "End",
          placeholder: "2026-01-15T10:00:00Z",
          help: "Optional.",
        },
        {
          ...timeZoneField,
          help: "Optional IANA time zone. Leave empty to keep the time zone of the event.",
        },
        { kind: "textarea", name: "description", label: "Notes", rows: 4, help: "Optional." },
        { kind: "text", name: "location", label: "Location", help: "Optional." },
        { kind: "text", name: "url", label: "URL", help: "Optional." },
        {
          kind: "select",
          name: "showAs",
          label: "Show as",
          options: [
            { value: "keep", label: "Keep current" },
            { value: "busy", label: "Busy" },
            { value: "free", label: "Free" },
          ],
        },
      ],
      validate: (config) => {
        if (isBlank(config.calendar)) return "Enter a calendar name or ID.";
        if (isBlank(config.eventId)) return "Enter an event ID.";
        if (config.allDay !== "keep" && (isBlank(config.start) || isBlank(config.end))) {
          return "Enter both Start and End when changing the event type.";
        }
        const hasChange =
          !isBlank(config.summary) ||
          !isBlank(config.start) ||
          !isBlank(config.end) ||
          !isBlank(config.description) ||
          !isBlank(config.location) ||
          !isBlank(config.url) ||
          config.showAs !== "keep";
        return hasChange ? null : "Choose at least one field to update.";
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const eventId = eventIdOf(config.eventId);
        const hasStart = !isBlank(config.start);
        const hasEnd = !isBlank(config.end);
        if (config.allDay !== "keep" && !(hasStart && hasEnd)) {
          throw new Error("Enter both Start and End when changing the event type.");
        }
        const changes: EventChanges = {
          summary: optionalTextOf(config.summary) ?? undefined,
          description: optionalTextOf(config.description) ?? undefined,
          location: optionalTextOf(config.location) ?? undefined,
          url: optionalTextOf(config.url) ?? undefined,
          transparency: transparencyOf(config.showAs),
        };
        const hasChange = Object.values(changes).some((value) => value !== undefined);
        if (!hasChange && !hasStart && !hasEnd) {
          throw new Error("Choose at least one field to update.");
        }
        const calendar = await calendarOf(call, config.calendar);
        assertWritable(calendar);
        const resource = await readEvent(call, calendar, eventId);
        const stored = parseCalendar(resource.data);
        const event = stored ? seriesOf(stored) : null;
        if (!stored || !event) throw new Error(`The event ${eventId} has no readable event data.`);

        if (hasStart || hasEnd) {
          const startIsDate = hasStart && isDateOnlyValue(config.start);
          const endIsDate = hasEnd && isDateOnlyValue(config.end);
          if (config.allDay === "keep" && hasStart && hasEnd && startIsDate !== endIsDate) {
            throw new Error(
              "Start and End must both be YYYY-MM-DD dates for all-day events, or both be date-times.",
            );
          }
          const allDay =
            config.allDay === "keep"
              ? hasStart
                ? startIsDate
                : endIsDate
              : config.allDay === "yes";
          const current = momentOfProperty(propertyIn(event, "DTSTART"));
          const timeZone =
            timeZoneOf(config.timeZone) ?? (current?.kind === "zoned" ? current.zone : null);
          if (hasStart) {
            changes.start = momentOfEndpoint(
              eventEndpointOf(config.start, "Start", allDay, timeZone),
            );
          }
          if (hasEnd) {
            changes.end = momentOfEndpoint(eventEndpointOf(config.end, "End", allDay, timeZone));
          }
        }

        applyChanges(stored, event, changes, Date.now());
        const data = serializeCalendar(stored);
        const response = await sendDav(call, {
          method: "PUT",
          url: eventUrlOf(calendar, eventId),
          body: data,
          contentType: calendarType,
          headers: resource.etag ? { "If-Match": resource.etag } : {},
          missing: `the event ${eventId} in ${calendar.name}`,
          conflict:
            "The event changed on iCloud while it was being updated, so nothing was saved. Run the step again.",
        });
        const etag = response.headers.etag ?? null;
        return { output: eventOfResource({ id: eventId, etag, data }, calendar.id) };
      },
    },
    delete_event: {
      label: "Delete Event",
      description: "Delete an event from a calendar. A repeating event is deleted as a whole.",
      keyPrefix: "icloud_delete",
      install: "account",
      docs: { result: "{ deleted, calendarId, eventId }." },
      output: deleteEventOutput,
      sample: icloudSamples.delete_event,
      config: z.object({
        calendar: z.json().default(""),
        eventId: z.json().default(""),
      }),
      fields: [calendarField, eventIdField],
      validate: (config) => {
        if (isBlank(config.calendar)) return "Enter a calendar name or ID.";
        return isBlank(config.eventId) ? "Enter an event ID." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const eventId = eventIdOf(config.eventId);
        const calendar = await calendarOf(call, config.calendar);
        assertWritable(calendar);
        await sendDav(call, {
          method: "DELETE",
          url: eventUrlOf(calendar, eventId),
          missing: `the event ${eventId} in ${calendar.name}`,
        });
        return { output: { deleted: true, calendarId: calendar.id, eventId } };
      },
    },
  },
});
