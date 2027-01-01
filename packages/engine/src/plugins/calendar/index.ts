import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, PollContext } from "../contract.ts";
import { googleHttpAuth } from "../google/api.ts";
import {
  accountOf,
  googleAuthorizeUrl,
  googleTokenUrl,
  isRecord,
  statusOf,
} from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { googleSetup } from "../google/setup.ts";
import { callCalendar } from "./api.ts";
import type { CalendarCall } from "./api.ts";
import {
  attendeesOf,
  calendarIdOf,
  calendarIdsOf,
  eventEndpointOf,
  eventIdOf,
  isBlank,
  isDateOnlyValue,
  limitOf,
  nextDayOf,
  optionalTextOf,
  recurrenceOf,
  requiredTextOf,
  rfc3339Of,
  timeZoneOf,
} from "./input.ts";
import type { EventEndpoint } from "./input.ts";
import {
  availabilityOutput,
  calendarOutput,
  calendarsOutput,
  deleteEventOutput,
  eventOutput,
  eventsOutput,
} from "./outputs.ts";
import { calendarSamples } from "./samples.ts";
import {
  calendarEntryOf,
  calendarOf,
  eventOf,
  hasMoreOf,
  itemsOf,
  recordOf,
  stringOf,
} from "./shape.ts";
import { pollEventChanges, pollStartingEvents } from "./triggers.ts";

const defaultScope = "https://www.googleapis.com/auth/calendar";
const readScope = "calendar.readonly";
const eventsScope = "calendar.events";
const writeScope = "calendar";
const maxListResults = 250;

const sendUpdateModes = ["none", "all", "externalOnly"] as const;
const visibilities = ["default", "public", "private"] as const;
const eventStatuses = ["confirmed", "tentative"] as const;
const responseStatuses = ["accepted", "tentative", "declined"] as const;
const accessRoles = ["any", "freeBusyReader", "reader", "writer", "owner"] as const;
const choices = ["no", "yes"] as const;
const intervals = ["1", "5", "15", "30", "60"] as const;
const maxMinutesBefore = 1440;

const calendarIdField: FieldSpec = {
  kind: "text",
  name: "calendarId",
  label: "Calendar",
  placeholder: "primary",
  help: "Leave empty for your primary calendar, or pass a calendar ID from List Calendars.",
};

const eventIdField: FieldSpec = {
  kind: "text",
  name: "eventId",
  label: "Event ID",
  placeholder: "{{ nodes.calendar_events_1.events[0].id }}",
  help: "The ID of the event, as returned by List Events or Create Event.",
};

const timeZoneField: FieldSpec = {
  kind: "timezone",
  name: "timeZone",
  label: "Time zone",
  help: "Optional IANA time zone. Used when Start or End has no offset such as Z or -05:00.",
};

const sendUpdatesField: FieldSpec = {
  kind: "select",
  name: "sendUpdates",
  label: "Notify guests",
  options: [
    { value: "none", label: "Do not send emails" },
    { value: "all", label: "All guests" },
    { value: "externalOnly", label: "External guests only" },
  ],
};

const intervalField: FieldSpec = {
  kind: "select",
  name: "interval",
  label: "Check every",
  options: intervals.map((value) => ({
    value,
    label: value === "1" ? "1 minute" : `${value} minutes`,
  })),
};

const searchField: FieldSpec = {
  kind: "text",
  name: "query",
  label: "Search",
  placeholder: "Design review",
  help: "Optional. Only events with this text in the title, description, location or guests start the workflow.",
};

const watchConfig = {
  calendarId: z.json().default("primary"),
  query: z.json().default(""),
  interval: z.enum(intervals).default("5"),
};

const eventDocs =
  "{ id, status, summary, description, location, htmlLink, hangoutLink, meetLink, allDay, start, end, timeZone, created, updated, creator, organizer, attendees, recurrence, recurringEventId, visibility, transparency, iCalUID }.";

function eventPath(calendarId: string, eventId?: string) {
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`;
  return eventId ? `${base}/${encodeURIComponent(eventId)}` : base;
}

function minutesBeforeOf(value: JsonValue) {
  const text = optionalTextOf(value) ?? "15";
  const minutes = Number(text);
  if (!/^\d+$/.test(text) || minutes > maxMinutesBefore) {
    throw new Error(`Minutes before must be a whole number from 0 to ${maxMinutesBefore}.`);
  }
  return minutes;
}

function changeTrigger(mode: "new" | "updated" | "cancelled") {
  return {
    kind: "poll" as const,
    install: "account" as const,
    output: eventOutput,
    config: z.object(watchConfig),
    fields: [calendarIdField, searchField, intervalField],
    everyMinutes: (config: { interval: string }) => Number(config.interval),
    poll: async ({
      config,
      installed,
      http,
      signal,
      state,
      limit,
    }: PollContext<{ calendarId: JsonValue; query: JsonValue }>) =>
      pollEventChanges(
        { http, installed, signal, scope: readScope },
        {
          mode,
          calendarId: calendarIdOf(config.calendarId),
          query: optionalTextOf(config.query),
          state,
          limit,
        },
      ),
  };
}

function endpointJsonOf(endpoint: EventEndpoint): JsonRecord {
  if ("date" in endpoint) return { date: endpoint.date };
  return {
    dateTime: endpoint.dateTime,
    ...(endpoint.timeZone ? { timeZone: endpoint.timeZone } : {}),
  };
}

function endpointPatchOf(endpoint: EventEndpoint, allDay: boolean): JsonRecord {
  if (allDay && "date" in endpoint) {
    return { date: endpoint.date, dateTime: null, timeZone: null };
  }
  if (!allDay && "dateTime" in endpoint) {
    return {
      dateTime: endpoint.dateTime,
      date: null,
      ...(endpoint.timeZone ? { timeZone: endpoint.timeZone } : {}),
    };
  }
  throw new Error("Start and End do not match the selected event type.");
}

function assertChronologicalRange(start: EventEndpoint, end: EventEndpoint, allDay: boolean) {
  if (allDay && "date" in start && "date" in end) {
    if (end.date <= start.date) {
      throw new Error(
        "End date must be after Start date (Google Calendar uses an exclusive end date).",
      );
    }
    return;
  }
  if (!allDay && "dateTime" in start && "dateTime" in end) {
    const hasOffset = (value: string) => /(Z|[+-]\d{2}:\d{2})$/i.test(value);
    if (hasOffset(start.dateTime) && hasOffset(end.dateTime)) {
      if (Date.parse(end.dateTime) <= Date.parse(start.dateTime)) {
        throw new Error("End time must be after Start time.");
      }
      return;
    }
    if (!hasOffset(start.dateTime) && !hasOffset(end.dateTime) && start.timeZone === end.timeZone) {
      if (end.dateTime <= start.dateTime) {
        throw new Error("End time must be after Start time.");
      }
    }
  }
}

type AttendeeChange = (current: JsonRecord[]) => JsonValue[];

// The whole attendee list is written back, so it is only accepted while the event is still the one
// that was read. Without this a reply arriving in between would be overwritten.
async function patchEvent(
  call: Omit<CalendarCall, "scope">,
  path: string,
  query: Record<string, string>,
  payload: JsonRecord,
  attendeesFrom: AttendeeChange | null,
) {
  let retried = false;
  for (;;) {
    let json = payload;
    let headers: Record<string, string> | null = null;
    if (attendeesFrom) {
      const event = recordOf(await callCalendar({ ...call, scope: readScope, request: { path } }));
      const current = Array.isArray(event.attendees) ? event.attendees.filter(isRecord) : [];
      json = { ...payload, attendees: attendeesFrom(current) };
      if (typeof event.etag === "string") headers = { "If-Match": event.etag };
    }
    try {
      return await callCalendar({
        ...call,
        scope: eventsScope,
        request: { method: "PATCH", path, query, json, ...(headers ? { headers } : {}) },
      });
    } catch (error) {
      if (retried || statusOf(error) !== 412) throw error;
      retried = true;
    }
  }
}

export const calendarPlugin = definePlugin({
  id: "calendar",
  name: "Google Calendar",
  description:
    "List calendars, search and manage events, respond to invites, and check availability.",
  icon: "GoogleCalendarLogo",
  hosts: ["www.googleapis.com", "oauth2.googleapis.com", "openidconnect.googleapis.com"],
  installs: {
    account: {
      httpAuth: googleHttpAuth,
      label: "Google Calendar account",
      description: "Search and manage events, calendars and availability in one Google account.",
      setupGuide: "/plugins/google-calendar/#set-up",
      setup: googleSetup({ name: "Google Calendar API", id: "calendar-json.googleapis.com" }),
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "1234567890-abc.apps.googleusercontent.com",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        apiName: "Google Calendar API",
        managedClient: "google",
        authorizeUrl: googleAuthorizeUrl,
        tokenUrl: googleTokenUrl,
        defaultScopes: [defaultScope],
        requiredScopes: ["openid", "email"],
        authorizeParams: { access_type: "offline", prompt: "consent" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    new_event: {
      ...changeTrigger("new"),
      label: "New Event",
      description: "Start the workflow when an event is added to a calendar.",
      keyPrefix: "calendar_new_event",
      docs: {
        result: `The new event, ${eventDocs} A repeating event starts one run for the series, not one for each time it repeats. Events added while the workflow is off are skipped.`,
      },
      sample: calendarSamples.event,
    },
    event_updated: {
      ...changeTrigger("updated"),
      label: "Event Updated",
      description: "Start the workflow when an event in a calendar is created or changed.",
      keyPrefix: "calendar_event_updated",
      docs: {
        result: `The event as it is now, ${eventDocs} It also starts for events that were just created and when a guest answers the invitation. Changes made while the workflow is off are skipped.`,
      },
      sample: calendarSamples.event,
    },
    event_cancelled: {
      ...changeTrigger("cancelled"),
      label: "Event Cancelled",
      description: "Start the workflow when an event in a calendar is cancelled or deleted.",
      keyPrefix: "calendar_event_cancelled",
      docs: {
        result: `The cancelled event, ${eventDocs} status is cancelled. Google keeps only part of a deleted event, so fields other than id can be empty. Events cancelled while the workflow is off are skipped.`,
      },
      sample: calendarSamples.cancelled_event,
    },
    event_start: {
      kind: "poll",
      label: "Event Start",
      description: "Start the workflow a number of minutes before an event begins.",
      keyPrefix: "calendar_event_start",
      install: "account",
      docs: {
        result: `The event that is about to start, ${eventDocs} Each time a repeating event repeats starts its own run. All-day events and cancelled events start nothing. The calendar is checked on a timer, so a run can start up to one check later than the minutes you chose, and an event created closer to its start than that begins a run on the next check.`,
      },
      output: eventOutput,
      sample: calendarSamples.event,
      config: z.object({ ...watchConfig, minutesBefore: z.json().default("15") }),
      fields: [
        calendarIdField,
        {
          kind: "text",
          name: "minutesBefore",
          label: "Minutes before",
          placeholder: "15",
          help: `How long before the event begins the workflow starts, from 0 to ${maxMinutesBefore}.`,
        },
        searchField,
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, installed, http, signal, state, limit }) =>
        pollStartingEvents(
          { http, installed, signal, scope: readScope },
          {
            calendarId: calendarIdOf(config.calendarId),
            query: optionalTextOf(config.query),
            minutesBefore: minutesBeforeOf(config.minutesBefore),
            state,
            limit,
          },
        ),
    },
  },
  actions: {
    list_calendars: {
      label: "List Calendars",
      description: "List the calendars in the connected Google account.",
      keyPrefix: "calendar_calendars",
      install: "account",
      docs: {
        result:
          "{ calendars, count, hasMore }. Each calendar is { id, summary, description, location, timeZone, primary, accessRole, backgroundColor, foregroundColor, selected, hidden }.",
      },
      output: calendarsOutput,
      sample: calendarSamples.list_calendars,
      config: z.object({
        minAccessRole: z.enum(accessRoles).default("any"),
        showHidden: z.enum(choices).default("no"),
        maxResults: z.json().default("50"),
      }),
      fields: [
        {
          kind: "select",
          name: "minAccessRole",
          label: "Minimum access",
          options: [
            { value: "any", label: "Any access level" },
            { value: "freeBusyReader", label: "Free/busy or higher" },
            { value: "reader", label: "Read or higher" },
            { value: "writer", label: "Write or higher" },
            { value: "owner", label: "Owner only" },
          ],
        },
        {
          kind: "select",
          name: "showHidden",
          label: "Hidden calendars",
          options: [
            { value: "no", label: "Leave out" },
            { value: "yes", label: "Include" },
          ],
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "50",
          help: `From 1 to ${maxListResults}.`,
        },
      ],
      run: async ({ config, installed, http, signal }) => {
        const limit = limitOf(config.maxResults, maxListResults, 50);
        const body = await callCalendar({
          http,
          installed,
          signal,
          scope: readScope,
          request: {
            path: "/users/me/calendarList",
            query: {
              maxResults: String(limit),
              ...(config.showHidden === "yes" ? { showHidden: "true" } : {}),
              ...(config.minAccessRole !== "any" ? { minAccessRole: config.minAccessRole } : {}),
            },
          },
        });
        const calendars = itemsOf(body).map(calendarEntryOf);
        return {
          output: {
            calendars,
            count: calendars.length,
            hasMore: hasMoreOf(body),
          },
        };
      },
    },
    create_calendar: {
      label: "Create Calendar",
      description: "Create a new secondary calendar in the Google account.",
      keyPrefix: "calendar_new",
      install: "account",
      docs: {
        result: "{ id, summary, description, location, timeZone } of the created calendar.",
      },
      output: calendarOutput,
      sample: calendarSamples.create_calendar,
      config: z.object({
        summary: z.json().default(""),
        description: z.json().default(""),
        timeZone: z.json().default(""),
        location: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "summary",
          label: "Name",
          placeholder: "Team Releases",
        },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 3,
          help: "Optional.",
        },
        {
          kind: "timezone",
          name: "timeZone",
          label: "Time zone",
          help: "Optional IANA time zone.",
        },
        {
          kind: "text",
          name: "location",
          label: "Location",
          help: "Optional.",
        },
      ],
      validate: (config) => (isBlank(config.summary) ? "Enter a calendar name." : null),
      run: async ({ config, installed, http, signal }) => {
        const summary = requiredTextOf(config.summary, "a calendar name");
        const description = optionalTextOf(config.description);
        const timeZone = timeZoneOf(config.timeZone);
        const location = optionalTextOf(config.location);
        const created = await callCalendar({
          http,
          installed,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            path: "/calendars",
            json: {
              summary,
              ...(description !== null ? { description } : {}),
              ...(timeZone ? { timeZone } : {}),
              ...(location !== null ? { location } : {}),
            },
          },
        });
        return { output: calendarOf(created) };
      },
    },
    list_events: {
      label: "List Events",
      description: "Search or list events in a calendar within an optional time range.",
      keyPrefix: "calendar_events",
      install: "account",
      docs: {
        result: `{ events, count, hasMore, nextPageToken, summary, timeZone }. Each event is ${eventDocs}`,
      },
      output: eventsOutput,
      sample: calendarSamples.list_events,
      config: z.object({
        calendarId: z.json().default("primary"),
        query: z.json().default(""),
        timeMin: z.json().default(""),
        timeMax: z.json().default(""),
        timeZone: z.json().default(""),
        expandRecurring: z.enum(choices).default("yes"),
        orderBy: z.enum(["startTime", "updated", "default"]).default("startTime"),
        showDeleted: z.enum(choices).default("no"),
        maxResults: z.json().default("25"),
        pageToken: z.json().default(""),
      }),
      fields: [
        calendarIdField,
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "Design review",
          help: "Optional free-text search across title, description, location and attendees.",
        },
        {
          kind: "text",
          name: "timeMin",
          label: "From",
          placeholder: "{{ today() }}",
          help: "Optional lower bound. Returns events that overlap this window. YYYY-MM-DD or RFC3339 timestamp.",
        },
        {
          kind: "text",
          name: "timeMax",
          label: "Until",
          placeholder: "2026-02-01T00:00:00Z",
          help: "Optional exclusive upper bound. Returns events that overlap this window. YYYY-MM-DD or RFC3339 timestamp.",
        },
        {
          ...timeZoneField,
          help: "Optional IANA time zone for returned times and any YYYY-MM-DD or local bounds above.",
        },
        {
          kind: "select",
          name: "expandRecurring",
          label: "Expand recurring events",
          options: [
            { value: "yes", label: "Yes, return each occurrence" },
            { value: "no", label: "No, return the series parent" },
          ],
        },
        {
          kind: "select",
          name: "orderBy",
          label: "Sort by",
          options: [
            { value: "startTime", label: "Start time (requires expanding recurring)" },
            { value: "updated", label: "Last updated" },
            { value: "default", label: "Calendar default" },
          ],
        },
        {
          kind: "select",
          name: "showDeleted",
          label: "Cancelled events",
          options: [
            { value: "no", label: "Leave out" },
            { value: "yes", label: "Include" },
          ],
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "25",
          help: `From 1 to ${maxListResults}.`,
        },
        {
          kind: "text",
          name: "pageToken",
          label: "Page token",
          help: "Optional. Pass nextPageToken from an earlier List Events step to fetch the next page.",
        },
      ],
      validate: (config) =>
        config.expandRecurring === "no" && config.orderBy === "startTime"
          ? "Sorting by start time requires expanding recurring events."
          : null,
      run: async ({ config, installed, http, signal }) => {
        if (config.expandRecurring === "no" && config.orderBy === "startTime") {
          throw new Error("Sorting by start time requires expanding recurring events.");
        }
        const calendarId = calendarIdOf(config.calendarId);
        const timeZone = timeZoneOf(config.timeZone);
        const timeMin = rfc3339Of(config.timeMin, "From", timeZone);
        const timeMax = rfc3339Of(config.timeMax, "Until", timeZone);
        if (timeMin && timeMax && Date.parse(timeMax) <= Date.parse(timeMin)) {
          throw new Error("Until must be after From.");
        }
        const query = optionalTextOf(config.query);
        const pageToken = optionalTextOf(config.pageToken);
        const limit = limitOf(config.maxResults, maxListResults, 25);
        const body = await callCalendar({
          http,
          installed,
          signal,
          scope: readScope,
          request: {
            path: eventPath(calendarId),
            query: {
              maxResults: String(limit),
              ...(config.expandRecurring === "yes" ? { singleEvents: "true" } : {}),
              ...(config.orderBy !== "default" ? { orderBy: config.orderBy } : {}),
              ...(config.showDeleted === "yes" ? { showDeleted: "true" } : {}),
              ...(query !== null ? { q: query } : {}),
              ...(timeMin ? { timeMin } : {}),
              ...(timeMax ? { timeMax } : {}),
              ...(timeZone ? { timeZone } : {}),
              ...(pageToken !== null ? { pageToken } : {}),
            },
          },
        });
        const record = recordOf(body);
        const events = itemsOf(body).map(eventOf);
        return {
          output: {
            events,
            count: events.length,
            hasMore: hasMoreOf(body),
            nextPageToken: stringOf(record.nextPageToken),
            summary: stringOf(record.summary),
            timeZone: stringOf(record.timeZone),
          },
        };
      },
    },
    get_event: {
      label: "Get Event",
      description: "Read the details of one calendar event.",
      keyPrefix: "calendar_get",
      install: "account",
      docs: { result: eventDocs },
      output: eventOutput,
      sample: calendarSamples.event,
      config: z.object({
        calendarId: z.json().default("primary"),
        eventId: z.json().default(""),
        timeZone: z.json().default(""),
      }),
      fields: [
        calendarIdField,
        eventIdField,
        {
          ...timeZoneField,
          help: "Optional IANA time zone for the returned event times.",
        },
      ],
      validate: (config) => (isBlank(config.eventId) ? "Enter an event ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const calendarId = calendarIdOf(config.calendarId);
        const eventId = eventIdOf(config.eventId);
        const timeZone = timeZoneOf(config.timeZone);
        const body = await callCalendar({
          http,
          installed,
          signal,
          scope: readScope,
          request: {
            path: eventPath(calendarId, eventId),
            ...(timeZone ? { query: { timeZone } } : {}),
          },
        });
        return { output: eventOf(body) };
      },
    },
    create_event: {
      label: "Create Event",
      description: "Schedule a new timed or all-day event on a calendar.",
      keyPrefix: "calendar_create",
      install: "account",
      docs: { result: eventDocs },
      output: eventOutput,
      sample: calendarSamples.event,
      config: z.object({
        calendarId: z.json().default("primary"),
        summary: z.json().default(""),
        allDay: z.enum(choices).default("no"),
        start: z.json().default(""),
        end: z.json().default(""),
        timeZone: z.json().default(""),
        description: z.json().default(""),
        location: z.json().default(""),
        attendees: z.json().default(""),
        addMeet: z.enum(choices).default("no"),
        sendUpdates: z.enum(sendUpdateModes).default("none"),
        visibility: z.enum(visibilities).default("default"),
        status: z.enum(eventStatuses).default("confirmed"),
        recurrence: z.json().default(""),
      }),
      fields: [
        calendarIdField,
        {
          kind: "text",
          name: "summary",
          label: "Title",
          placeholder: "Project kickoff",
        },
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
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 4,
          help: "Optional.",
        },
        {
          kind: "text",
          name: "location",
          label: "Location",
          placeholder: "Room 4B or https://...",
          help: "Optional.",
        },
        {
          kind: "text",
          name: "attendees",
          label: "Attendees",
          placeholder: "ada@example.com, Grace Hopper <grace@example.com>",
          help: "Optional. Email addresses separated by commas or newlines, or a JSON list.",
        },
        {
          kind: "select",
          name: "addMeet",
          label: "Google Meet",
          options: [
            { value: "no", label: "Do not add" },
            { value: "yes", label: "Add a Google Meet link" },
          ],
        },
        sendUpdatesField,
        {
          kind: "select",
          name: "visibility",
          label: "Visibility",
          options: [
            { value: "default", label: "Calendar default" },
            { value: "public", label: "Public" },
            { value: "private", label: "Private" },
          ],
        },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "confirmed", label: "Confirmed" },
            { value: "tentative", label: "Tentative" },
          ],
        },
        {
          kind: "textarea",
          name: "recurrence",
          label: "Recurrence",
          rows: 2,
          placeholder: "RRULE:FREQ=WEEKLY;COUNT=5",
          help: "Optional. One RRULE, EXRULE, RDATE or EXDATE per line. Timed repeating events require Time zone.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.summary)) return "Enter an event title.";
        if (isBlank(config.start)) return "Enter a start date or time.";
        if (config.allDay !== "yes" && isBlank(config.end)) return "Enter an end time.";
        if (!isBlank(config.recurrence) && config.allDay !== "yes" && isBlank(config.timeZone)) {
          return "Set Time zone for a repeating timed event.";
        }
        return null;
      },
      run: async ({ config, installed, http, signal }) => {
        const calendarId = calendarIdOf(config.calendarId);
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
        assertChronologicalRange(start, end, allDay);
        const description = optionalTextOf(config.description);
        const location = optionalTextOf(config.location);
        const attendees = attendeesOf(config.attendees);
        const addMeet = config.addMeet === "yes";
        const payload: JsonRecord = {
          summary,
          start: endpointJsonOf(start),
          end: endpointJsonOf(end),
          status: config.status,
          ...(config.visibility !== "default" ? { visibility: config.visibility } : {}),
          ...(description !== null ? { description } : {}),
          ...(location !== null ? { location } : {}),
          ...(attendees ? { attendees } : {}),
          ...(recurrence ? { recurrence } : {}),
          ...(addMeet
            ? {
                conferenceData: {
                  createRequest: {
                    requestId: crypto.randomUUID(),
                    conferenceSolutionKey: { type: "hangoutsMeet" },
                  },
                },
              }
            : {}),
        };
        const created = await callCalendar({
          http,
          installed,
          signal,
          scope: eventsScope,
          request: {
            method: "POST",
            path: eventPath(calendarId),
            query: {
              sendUpdates: config.sendUpdates,
              ...(addMeet ? { conferenceDataVersion: "1" } : {}),
            },
            json: payload,
          },
        });
        return { output: eventOf(created) };
      },
    },
    quick_add_event: {
      label: "Quick Add Event",
      description: "Create an event from a plain-text sentence such as Lunch tomorrow at noon.",
      keyPrefix: "calendar_quick",
      install: "account",
      docs: { result: eventDocs },
      output: eventOutput,
      sample: calendarSamples.quick_add_event,
      config: z.object({
        calendarId: z.json().default("primary"),
        text: z.json().default(""),
        sendUpdates: z.enum(sendUpdateModes).default("none"),
      }),
      fields: [
        calendarIdField,
        {
          kind: "text",
          name: "text",
          label: "Description",
          placeholder: "Appointment at Somewhere on June 3rd 10am-10:25am",
          help: "Natural-language description parsed by Google Calendar.",
        },
        sendUpdatesField,
      ],
      validate: (config) => (isBlank(config.text) ? "Enter an event description." : null),
      run: async ({ config, installed, http, signal }) => {
        const calendarId = calendarIdOf(config.calendarId);
        const text = requiredTextOf(config.text, "an event description");
        const created = await callCalendar({
          http,
          installed,
          signal,
          scope: eventsScope,
          request: {
            method: "POST",
            path: `${eventPath(calendarId)}/quickAdd`,
            query: { text, sendUpdates: config.sendUpdates },
          },
        });
        return { output: eventOf(created) };
      },
    },
    update_event: {
      label: "Update Event",
      description: "Change the title, time, location, description or attendees of an event.",
      keyPrefix: "calendar_update",
      install: "account",
      docs: { result: `${eventDocs} Fields you leave empty keep their current value.` },
      output: eventOutput,
      sample: calendarSamples.event,
      config: z.object({
        calendarId: z.json().default("primary"),
        eventId: z.json().default(""),
        summary: z.json().default(""),
        allDay: z.enum(["keep", "no", "yes"]).default("keep"),
        start: z.json().default(""),
        end: z.json().default(""),
        timeZone: z.json().default(""),
        description: z.json().default(""),
        location: z.json().default(""),
        attendeesMode: z.enum(["keep", "replace", "add", "clear"]).default("keep"),
        attendees: z.json().default(""),
        addMeet: z.enum(["keep", "yes", "no"]).default("keep"),
        sendUpdates: z.enum(sendUpdateModes).default("none"),
        visibility: z.enum(["keep", ...visibilities]).default("keep"),
        status: z.enum(["keep", ...eventStatuses]).default("keep"),
      }),
      fields: [
        calendarIdField,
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
        timeZoneField,
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 4,
          help: "Optional.",
        },
        { kind: "text", name: "location", label: "Location", help: "Optional." },
        {
          kind: "select",
          name: "attendeesMode",
          label: "Attendees",
          options: [
            { value: "keep", label: "Keep existing" },
            { value: "add", label: "Add to existing" },
            { value: "replace", label: "Replace all" },
            { value: "clear", label: "Remove all" },
          ],
        },
        {
          kind: "text",
          name: "attendees",
          label: "Attendee emails",
          placeholder: "ada@example.com, Grace Hopper <grace@example.com>",
          showWhen: { field: "attendeesMode", equals: ["add", "replace"] },
        },
        {
          kind: "select",
          name: "addMeet",
          label: "Google Meet",
          options: [
            { value: "keep", label: "Keep current" },
            { value: "yes", label: "Add a Google Meet link" },
            { value: "no", label: "Remove conference link" },
          ],
        },
        sendUpdatesField,
        {
          kind: "select",
          name: "visibility",
          label: "Visibility",
          options: [
            { value: "keep", label: "Keep current" },
            { value: "default", label: "Calendar default" },
            { value: "public", label: "Public" },
            { value: "private", label: "Private" },
          ],
        },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "keep", label: "Keep current" },
            { value: "confirmed", label: "Confirmed" },
            { value: "tentative", label: "Tentative" },
          ],
        },
      ],
      validate: (config) => {
        if (isBlank(config.eventId)) return "Enter an event ID.";
        if (config.allDay !== "keep" && (isBlank(config.start) || isBlank(config.end))) {
          return "Enter both Start and End when changing the event type.";
        }
        const needsAttendees = config.attendeesMode === "add" || config.attendeesMode === "replace";
        if (needsAttendees && isBlank(config.attendees)) {
          return "Enter at least one attendee.";
        }
        const hasChange =
          !isBlank(config.summary) ||
          !isBlank(config.start) ||
          !isBlank(config.end) ||
          !isBlank(config.description) ||
          !isBlank(config.location) ||
          config.attendeesMode !== "keep" ||
          config.addMeet !== "keep" ||
          config.visibility !== "keep" ||
          config.status !== "keep";
        return hasChange ? null : "Choose at least one field to update.";
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const calendarId = calendarIdOf(config.calendarId);
        const eventId = eventIdOf(config.eventId);
        const timeZone = timeZoneOf(config.timeZone);
        const path = eventPath(calendarId, eventId);

        const summary = optionalTextOf(config.summary);
        const description = optionalTextOf(config.description);
        const location = optionalTextOf(config.location);
        const hasStart = !isBlank(config.start);
        const hasEnd = !isBlank(config.end);

        const payload: JsonRecord = {};
        if (summary !== null) payload.summary = summary;
        if (description !== null) payload.description = description;
        if (location !== null) payload.location = location;
        if (config.visibility !== "keep") payload.visibility = config.visibility;
        if (config.status !== "keep") payload.status = config.status;

        if (config.allDay !== "keep" && !(hasStart && hasEnd)) {
          throw new Error("Enter both Start and End when changing the event type.");
        }

        if (hasStart || hasEnd) {
          let allDay: boolean;
          if (config.allDay === "yes") {
            allDay = true;
          } else if (config.allDay === "no") {
            allDay = false;
          } else {
            const startIsDate = hasStart && isDateOnlyValue(config.start);
            const endIsDate = hasEnd && isDateOnlyValue(config.end);
            if (hasStart && hasEnd && startIsDate !== endIsDate) {
              throw new Error(
                "Start and End must both be YYYY-MM-DD dates for all-day events, or both be date-times.",
              );
            }
            allDay = hasStart ? startIsDate : endIsDate;
          }
          const start = hasStart ? eventEndpointOf(config.start, "Start", allDay, timeZone) : null;
          const end = hasEnd ? eventEndpointOf(config.end, "End", allDay, timeZone) : null;
          if (start && end) assertChronologicalRange(start, end, allDay);
          if (start) payload.start = endpointPatchOf(start, allDay);
          if (end) payload.end = endpointPatchOf(end, allDay);
        }

        let attendeesFrom: AttendeeChange | null = null;
        if (config.attendeesMode === "clear") {
          payload.attendees = [];
        } else if (config.attendeesMode === "replace" || config.attendeesMode === "add") {
          const requested = attendeesOf(config.attendees);
          if (!requested) throw new Error("Enter at least one attendee.");
          attendeesFrom = (current) => {
            const byEmail = new Map<string, JsonRecord>();
            for (const item of current) {
              if (typeof item.email === "string" && item.email.trim()) {
                byEmail.set(item.email.trim().toLowerCase(), item);
              }
            }
            if (config.attendeesMode === "replace") {
              return requested.map((entry) => {
                const previous = byEmail.get(entry.email.toLowerCase());
                return previous ? { ...previous, ...entry } : entry;
              });
            }
            const merged: JsonValue[] = [...current];
            for (const entry of requested) {
              const key = entry.email.toLowerCase();
              if (byEmail.has(key)) continue;
              byEmail.set(key, entry);
              merged.push(entry);
            }
            return merged;
          };
        }

        if (config.addMeet === "yes") {
          payload.conferenceData = {
            createRequest: {
              requestId: crypto.randomUUID(),
              conferenceSolutionKey: { type: "hangoutsMeet" },
            },
          };
        } else if (config.addMeet === "no") {
          payload.conferenceData = null;
        }

        if (Object.keys(payload).length === 0 && !attendeesFrom) {
          throw new Error("Choose at least one field to update.");
        }

        const updated = await patchEvent(
          call,
          path,
          {
            sendUpdates: config.sendUpdates,
            ...(config.addMeet !== "keep" ? { conferenceDataVersion: "1" } : {}),
          },
          payload,
          attendeesFrom,
        );
        return { output: eventOf(updated) };
      },
    },
    delete_event: {
      label: "Delete Event",
      description: "Delete an event from a calendar.",
      keyPrefix: "calendar_delete",
      install: "account",
      docs: { result: "{ deleted, calendarId, eventId }." },
      output: deleteEventOutput,
      sample: calendarSamples.delete_event,
      config: z.object({
        calendarId: z.json().default("primary"),
        eventId: z.json().default(""),
        sendUpdates: z.enum(sendUpdateModes).default("none"),
      }),
      fields: [calendarIdField, eventIdField, sendUpdatesField],
      validate: (config) => (isBlank(config.eventId) ? "Enter an event ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const calendarId = calendarIdOf(config.calendarId);
        const eventId = eventIdOf(config.eventId);
        await callCalendar({
          http,
          installed,
          signal,
          scope: eventsScope,
          request: {
            method: "DELETE",
            path: eventPath(calendarId, eventId),
            query: { sendUpdates: config.sendUpdates },
          },
        });
        return { output: { deleted: true, calendarId, eventId } };
      },
    },
    respond_to_event: {
      label: "Respond to Event",
      description: "Accept, decline or mark tentative an invitation on your calendar.",
      keyPrefix: "calendar_rsvp",
      install: "account",
      docs: { result: eventDocs },
      output: eventOutput,
      sample: calendarSamples.respond_to_event,
      config: z.object({
        calendarId: z.json().default("primary"),
        eventId: z.json().default(""),
        response: z.enum(responseStatuses).default("accepted"),
        comment: z.json().default(""),
        sendUpdates: z.enum(sendUpdateModes).default("none"),
      }),
      fields: [
        calendarIdField,
        eventIdField,
        {
          kind: "select",
          name: "response",
          label: "Response",
          options: [
            { value: "accepted", label: "Accept" },
            { value: "tentative", label: "Maybe (tentative)" },
            { value: "declined", label: "Decline" },
          ],
        },
        {
          kind: "text",
          name: "comment",
          label: "Note",
          help: "Optional comment included with your response.",
        },
        sendUpdatesField,
      ],
      validate: (config) => (isBlank(config.eventId) ? "Enter an event ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const calendarId = calendarIdOf(config.calendarId);
        const eventId = eventIdOf(config.eventId);
        const accountEmail = installed?.account?.trim().toLowerCase() ?? "";
        const comment = optionalTextOf(config.comment);
        const updated = await patchEvent(
          call,
          eventPath(calendarId, eventId),
          { sendUpdates: config.sendUpdates },
          {},
          (attendees) => {
            const targetIndex = attendees.findIndex(
              (item) =>
                item.self === true ||
                (accountEmail !== "" &&
                  typeof item.email === "string" &&
                  item.email.trim().toLowerCase() === accountEmail),
            );
            if (targetIndex === -1) {
              throw new Error("This Google account is not listed as an attendee on that event.");
            }
            return attendees.map((item, index) =>
              index === targetIndex
                ? {
                    ...item,
                    responseStatus: config.response,
                    ...(comment !== null ? { comment } : {}),
                  }
                : item,
            );
          },
        );
        return { output: eventOf(updated) };
      },
    },
    check_availability: {
      label: "Check Availability",
      description: "Check free/busy times across one or more calendars in a time range.",
      keyPrefix: "calendar_freebusy",
      install: "account",
      docs: {
        result:
          "{ timeMin, timeMax, available, busyCount, calendars }. Each calendar is { calendarId, busy: [{ start, end }], errors }.",
      },
      output: availabilityOutput,
      sample: calendarSamples.check_availability,
      config: z.object({
        calendars: z.json().default("primary"),
        timeMin: z.json().default(""),
        timeMax: z.json().default(""),
        timeZone: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "calendars",
          label: "Calendars",
          placeholder: "primary",
          help: "Calendar IDs separated by commas or newlines. Leave empty for your primary calendar.",
        },
        {
          kind: "text",
          name: "timeMin",
          label: "From",
          placeholder: "2026-01-15T09:00:00Z",
          help: "Start of the window (YYYY-MM-DD or RFC3339 timestamp).",
        },
        {
          kind: "text",
          name: "timeMax",
          label: "Until",
          placeholder: "2026-01-15T17:00:00Z",
          help: "End of the window (YYYY-MM-DD or RFC3339 timestamp).",
        },
        timeZoneField,
      ],
      validate: (config) => {
        if (isBlank(config.timeMin)) return "Enter the start of the window.";
        if (isBlank(config.timeMax)) return "Enter the end of the window.";
        return null;
      },
      run: async ({ config, installed, http, signal }) => {
        const ids = calendarIdsOf(config.calendars);
        const timeZone = timeZoneOf(config.timeZone);
        const timeMin = rfc3339Of(config.timeMin, "From", timeZone);
        const timeMax = rfc3339Of(config.timeMax, "Until", timeZone);
        if (!timeMin || !timeMax) throw new Error("Enter both From and Until times.");
        if (Date.parse(timeMax) <= Date.parse(timeMin)) {
          throw new Error("Until must be after From.");
        }
        const body = await callCalendar({
          http,
          installed,
          signal,
          scope: readScope,
          request: {
            method: "POST",
            path: "/freeBusy",
            json: {
              timeMin,
              timeMax,
              ...(timeZone ? { timeZone } : {}),
              items: ids.map((id) => ({ id })),
            },
          },
        });
        const record = recordOf(body);
        const calendarsMap = recordOf(record.calendars);
        const calendarsByLower = new Map(
          Object.entries(calendarsMap).map(([key, value]) => [key.toLowerCase(), value]),
        );
        let busyCount = 0;
        let errorCount = 0;
        const calendars = ids.map((calendarId) => {
          const direct = calendarsMap[calendarId];
          const rawEntry = isRecord(direct)
            ? direct
            : calendarsByLower.get(calendarId.toLowerCase());
          if (!isRecord(rawEntry)) {
            errorCount += 1;
            return {
              calendarId,
              busy: [],
              errors: [{ domain: null, reason: "notReturned" }],
            };
          }
          const busy = Array.isArray(rawEntry.busy)
            ? rawEntry.busy.flatMap((slot) =>
                isRecord(slot) && typeof slot.start === "string" && typeof slot.end === "string"
                  ? [{ start: slot.start, end: slot.end }]
                  : [],
              )
            : [];
          const errors = Array.isArray(rawEntry.errors)
            ? rawEntry.errors.flatMap((err) =>
                isRecord(err)
                  ? [{ domain: stringOf(err.domain), reason: stringOf(err.reason) }]
                  : [],
              )
            : [];
          busyCount += busy.length;
          errorCount += errors.length;
          return { calendarId, busy, errors };
        });
        return {
          output: {
            timeMin: stringOf(record.timeMin) ?? timeMin,
            timeMax: stringOf(record.timeMax) ?? timeMax,
            available: busyCount === 0 && errorCount === 0,
            busyCount,
            calendars,
          },
        };
      },
    },
  },
});
