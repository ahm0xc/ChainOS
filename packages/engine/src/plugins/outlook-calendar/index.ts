import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import {
  attendeesOf,
  isBlank,
  isDateOnlyValue,
  limitOf,
  optionalTextOf,
  requiredTextOf,
  rfc3339Of,
  timeZoneOf,
} from "../calendar/input.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, WebhookParseResult } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { microsoftHttpAuth } from "../outlook/api.ts";
import { accountOf, microsoftAuthorizeUrl, microsoftTokenUrl } from "../outlook/api.ts";
import { microsoftSetup } from "../outlook/setup.ts";
import { callCalendar, readScope, writeScope } from "./api.ts";
import type { CalendarCall } from "./api.ts";
import {
  allDayRangeOf,
  eventIdOf,
  graphAttendeesOf,
  graphTimeOf,
  instantOf,
  requiredInstantOf,
} from "./input.ts";
import {
  availabilityOutput,
  calendarsOutput,
  changeOutput,
  deletedOutput,
  eventOutput,
  eventsOutput,
  responseOutput,
} from "./outputs.ts";
import { outlookCalendarSamples } from "./samples.ts";
import { calendarOf, eventOf, listOf, recordOf, stringOf, timeOf, zonedTextOf } from "./shape.ts";
import {
  changesOf,
  eventFilters,
  notificationsOf,
  renewSubscription,
  subscribe,
  trustedNotificationsOf,
  unsubscribe,
} from "./webhook.ts";

type BusyBlock = { start: string; end: string; status: string };

const maxListResults = 100;
const maxPageRequests = 10;
const maxPeople = 20;
const defaultWindowDays = 7;
const day = 24 * 60 * 60 * 1000;
const graphOrigin = "https://graph.microsoft.com/";
const textBody = { Prefer: 'outlook.body-content-type="text"' };

const choices = ["no", "yes"] as const;
const showAsValues = ["free", "tentative", "busy", "oof", "workingElsewhere"] as const;
const responses = ["accepted", "tentative", "declined"] as const;

const responsePaths: Record<(typeof responses)[number], string> = {
  accepted: "accept",
  tentative: "tentativelyAccept",
  declined: "decline",
};

const showAsOptions = [
  { value: "free", label: "Free" },
  { value: "tentative", label: "Tentative" },
  { value: "busy", label: "Busy" },
  { value: "oof", label: "Out of office" },
  { value: "workingElsewhere", label: "Working elsewhere" },
];

const calendarField: FieldSpec = {
  kind: "text",
  name: "calendar",
  label: "Calendar",
  placeholder: "Work",
  help: "Optional. A calendar name or an ID from List Calendars. Leave empty for your default calendar.",
};

const eventIdField: FieldSpec = {
  kind: "text",
  name: "eventId",
  label: "Event ID",
  placeholder: "{{ trigger.eventId }}",
  help: "The Outlook ID of the event, as returned by the Calendar Event trigger, List Events or Create Event.",
};

const timeZoneField: FieldSpec = {
  kind: "timezone",
  name: "timeZone",
  label: "Time zone",
  help: "Optional. Used for times you enter without an offset such as Z or -05:00, and for the times in the result. Leave empty for UTC.",
};

const eventDocs =
  "{ id, subject, preview, description, location, webLink, onlineMeetingUrl, allDay, start, end, createdAt, updatedAt, organizer, attendees, isOrganizer, isCancelled, response, showAs, sensitivity, importance, categories, type, seriesMasterId, iCalUId, hasAttachments }. start and end are ISO 8601 in the chosen time zone, or UTC without one. All-day events give dates such as 2026-01-15, and end is the day after the last day. Each attendee is { email, name, type, response }.";

function nextPageOf(body: JsonValue) {
  const link = recordOf(body)["@odata.nextLink"];
  return typeof link === "string" && link.startsWith(graphOrigin) ? link : null;
}

function eventPath(id: string) {
  return `/events/${id}`;
}

async function calendarsOf(call: CalendarCall) {
  const found: JsonRecord[] = [];
  let page: string | null = null;
  for (let requests = 0; requests < maxPageRequests; requests++) {
    const listed = await callCalendar({
      ...call,
      scope: readScope,
      request: page ? { url: page } : { path: "/calendars", query: { $top: "100" } },
    });
    found.push(...listOf(listed).map(calendarOf));
    page = nextPageOf(listed);
    if (!page) break;
  }
  return found;
}

async function calendarPathOf(call: CalendarCall, value: JsonValue) {
  const wanted = textOf(value).trim();
  if (!wanted) return "";
  const calendars = await calendarsOf(call);
  const byId = calendars.find((calendar) => calendar.id === wanted);
  const named = calendars.filter(
    (calendar) => stringOf(calendar.name)?.toLowerCase() === wanted.toLowerCase(),
  );
  if (!byId && named.length > 1) {
    throw new Error(`More than one calendar is called ${wanted}. Use its ID from List Calendars.`);
  }
  const id = stringOf((byId ?? named[0])?.id) ?? (/^[\w=-]{40,}$/.test(wanted) ? wanted : null);
  if (!id) {
    throw new Error(`Outlook has no calendar called ${wanted}. Run List Calendars to see them.`);
  }
  return `/calendars/${encodeURIComponent(id)}`;
}

function matches(event: JsonRecord, search: string) {
  if (!search) return true;
  const people = [event.organizer, ...(Array.isArray(event.attendees) ? event.attendees : [])];
  const texts = [
    event.subject,
    event.location,
    event.preview,
    ...people.flatMap((person) => (isRecord(person) ? [person.email, person.name] : [])),
  ];
  return texts.some((text) => typeof text === "string" && text.toLowerCase().includes(search));
}

function viewOf(
  call: CalendarCall,
  base: string,
  range: { from: string; until: string },
  query: Record<string, string>,
) {
  let page: string | null = null;
  let requests = 0;
  async function next() {
    if (requests > 0 && !page) return null;
    if (requests >= maxPageRequests) return null;
    requests++;
    const listed = await callCalendar({
      ...call,
      scope: readScope,
      request: page
        ? { url: page, headers: textBody }
        : {
            path: `${base}/calendarView`,
            query: {
              startDateTime: range.from,
              endDateTime: range.until,
              $orderby: "start/dateTime",
              ...query,
            },
            headers: textBody,
          },
    });
    page = nextPageOf(listed);
    return listOf(listed);
  }
  return { next, hasNext: () => page !== null };
}

function showAsOf(value: string | null) {
  return value && (showAsValues as readonly string[]).includes(value) ? value : null;
}

function busyTimeOf(value: JsonValue | undefined, allDay: boolean, timeZone: string | null) {
  if (!allDay) return timeOf(value, false, timeZone);
  const date = timeOf(value, true, timeZone);
  const instant = date ? rfc3339Of(date, "Start", timeZone) : null;
  return instant ? zonedTextOf(Date.parse(instant), timeZone) : null;
}

function busyBlockOf(
  item: JsonValue,
  status: string | null,
  allDay: boolean,
  timeZone: string | null,
): BusyBlock[] {
  const record = recordOf(item);
  const start = busyTimeOf(record.start, allDay, timeZone);
  const end = busyTimeOf(record.end, allDay, timeZone);
  return start && end && status && status !== "free" ? [{ start, end, status }] : [];
}

async function ownBusyOf(
  call: CalendarCall,
  range: { from: string; until: string },
  timeZone: string | null,
) {
  const view = viewOf(call, "", range, {
    $top: "100",
    $select: "start,end,showAs,isAllDay,isCancelled",
  });
  const busy: BusyBlock[] = [];
  for (let items = await view.next(); items; items = await view.next()) {
    for (const item of items) {
      const record = recordOf(item);
      if (record.isCancelled === true) continue;
      const status = showAsOf(stringOf(record.showAs));
      busy.push(...busyBlockOf(item, status, record.isAllDay === true, timeZone));
    }
  }
  const error = view.hasNext()
    ? "There are too many events in this range to check them all. Use a shorter range."
    : null;
  return { busy, error };
}

function peopleOf(value: JsonValue) {
  const people = (attendeesOf(value) ?? []).map((person) => person.email);
  if (people.length > maxPeople) throw new Error(`Check at most ${maxPeople} people at once.`);
  return people;
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

export const outlookCalendarPlugin = definePlugin({
  id: "outlook-calendar",
  name: "Outlook Calendar",
  description:
    "React to calendar changes, and list, create, update and answer events in an Outlook or Microsoft 365 calendar.",
  icon: "Clock",
  hosts: ["graph.microsoft.com", "login.microsoftonline.com"],
  installs: {
    account: {
      httpAuth: microsoftHttpAuth,
      label: "Outlook Calendar account",
      description: "Read and manage the calendar events of one Microsoft account.",
      setupGuide: "/plugins/outlook-calendar/#set-up",
      setup: microsoftSetup,
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "00000000-0000-0000-0000-000000000000",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        provider: "Microsoft",
        apiName: "Microsoft Graph API",
        missingRefreshTokenHelp:
          "Microsoft did not return a refresh token. Remove the app at myapps.microsoft.com, then connect again.",
        storesRequestedScopes: true,
        authorizeUrl: microsoftAuthorizeUrl,
        tokenUrl: microsoftTokenUrl,
        defaultScopes: [writeScope],
        requiredScopes: ["offline_access", "User.Read"],
        authorizeParams: { prompt: "select_account" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Calendar Event",
      description:
        "Start the workflow when an event is created, changed or removed in the Outlook calendar.",
      keyPrefix: "outlook_cal_event",
      install: "account",
      docs: {
        result:
          "{ changeType, eventId, changes, count }. changeType is created, updated or deleted, and eventId is the event it happened to. Outlook says which event changed, not what it looks like now, so add a Get Event node with {{ trigger.eventId }} to read it. A deleted event can no longer be read. Outlook can deliver several changes together: changeType and eventId are the first one and changes lists them all. An invitation you receive counts as created, and Outlook often sends updated right after created. Runs only while the workflow is published and on, and ChainOS must be on a public HTTPS address. Turning the workflow on subscribes to the calendar and turning it off unsubscribes. ChainOS renews the subscription by itself. After reconnecting the plugin, turn the workflow off and on again.",
      },
      output: changeOutput,
      sample: outlookCalendarSamples.change,
      config: z.object({ events: z.enum(eventFilters).default("any") }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Run when",
          options: [
            { value: "any", label: "An event is created, changed or removed" },
            { value: "created", label: "An event is created" },
            { value: "updated", label: "An event is changed" },
            { value: "created_updated", label: "An event is created or changed" },
            { value: "deleted", label: "An event is removed" },
          ],
          help: "Events on every calendar in the account count, and so do invitations you receive.",
        },
      ],
      method: () => "POST",
      parse: async ({ request, config, installed, state = null }) => {
        const validationToken = request.query.validationToken;
        if (validationToken) {
          return {
            response: {
              status: 200,
              headers: {
                "Content-Type": "text/plain; charset=utf-8",
                "X-Content-Type-Options": "nosniff",
              },
              body: validationToken,
            },
          };
        }
        const notifications = notificationsOf(request.body);
        if (notifications.length === 0) {
          throw new Error("The request is not a Microsoft Graph change notification.");
        }
        const trusted = await trustedNotificationsOf(notifications, state, installed);
        if (trusted.length === 0) {
          return answerOf(401, {
            error: "The notification does not match the subscription this workflow set up.",
          });
        }
        const changes = changesOf(trusted, config.events);
        const first = changes[0];
        if (!first) return answerOf(202, { skipped: true });
        return {
          payload: {
            changeType: first.changeType,
            eventId: first.eventId,
            changes,
            count: changes.length,
          },
        };
      },
      enable: async ({ config, installed, saveInstalled, http, signal, webhookUrl }) =>
        subscribe({ http, installed, saveInstalled, signal }, config.events, webhookUrl),
      renew: async ({ config, installed, saveInstalled, http, signal, webhookUrl, state }) =>
        renewSubscription(
          { http, installed, saveInstalled, signal },
          state,
          config.events,
          webhookUrl,
        ),
      disable: async ({ installed, saveInstalled, http, signal, state }) =>
        unsubscribe({ http, installed, saveInstalled, signal }, state),
    },
  },
  actions: {
    list_events: {
      label: "List Events",
      description:
        "List the events in a time range, with repeating events as separate occurrences.",
      keyPrefix: "outlook_cal_events",
      install: "account",
      docs: {
        result: `{ events, count, hasMore, from, until }. Events are sorted by start time. Each event is ${eventDocs}`,
      },
      output: eventsOutput,
      sample: outlookCalendarSamples.events,
      config: z.object({
        calendar: z.json().default(""),
        from: z.json().default(""),
        until: z.json().default(""),
        timeZone: z.json().default(""),
        query: z.json().default(""),
        maxResults: z.json().default("25"),
      }),
      fields: [
        calendarField,
        {
          kind: "text",
          name: "from",
          label: "From",
          placeholder: "2026-01-15 or 2026-01-15T09:00:00Z",
          help: "Optional. The start of the time range, as YYYY-MM-DD or a date and time. Leave empty for now.",
        },
        {
          kind: "text",
          name: "until",
          label: "Until",
          placeholder: "2026-01-22",
          help: `Optional. The end of the time range. Leave empty for ${defaultWindowDays} days after From.`,
        },
        timeZoneField,
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "Design review",
          help: "Optional. Keeps only events with this text in the title, location, description preview or people.",
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "25",
          help: `From 1 to ${maxListResults}.`,
        },
      ],
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const call = { http, installed, saveInstalled, signal };
        const timeZone = timeZoneOf(config.timeZone);
        const limit = limitOf(config.maxResults, maxListResults, 25);
        const from = instantOf(config.from, "From", timeZone) ?? new Date().toISOString();
        const until =
          instantOf(config.until, "Until", timeZone) ??
          new Date(Date.parse(from) + defaultWindowDays * day).toISOString();
        if (Date.parse(until) <= Date.parse(from)) throw new Error("Until must be after From.");
        const search = optionalTextOf(config.query)?.toLowerCase() ?? "";
        const base = await calendarPathOf(call, config.calendar);
        const view = viewOf(
          call,
          base,
          { from, until },
          { $top: String(search ? maxListResults : limit) },
        );
        const events: JsonRecord[] = [];
        let hasMore = false;
        while (!hasMore) {
          const items = await view.next();
          if (!items) break;
          for (const item of items) {
            const event = eventOf(item, timeZone);
            if (!matches(event, search)) continue;
            if (events.length === limit) {
              hasMore = true;
              break;
            }
            events.push(event);
          }
          if (events.length === limit && view.hasNext()) hasMore = true;
        }
        return {
          output: {
            events,
            count: events.length,
            hasMore: hasMore || view.hasNext(),
            from: zonedTextOf(Date.parse(from), timeZone),
            until: zonedTextOf(Date.parse(until), timeZone),
          },
        };
      },
    },
    get_event: {
      label: "Get Event",
      description: "Read one calendar event, with its description and attendees.",
      keyPrefix: "outlook_cal_get",
      install: "account",
      docs: { result: eventDocs },
      output: eventOutput,
      sample: outlookCalendarSamples.event,
      config: z.object({
        eventId: z.json().default(""),
        timeZone: z.json().default(""),
      }),
      fields: [
        eventIdField,
        { ...timeZoneField, help: "Optional. The time zone for the times in the result." },
      ],
      validate: (config) => (isBlank(config.eventId) ? "Enter an event ID." : null),
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const event = await callCalendar({
          http,
          installed,
          saveInstalled,
          signal,
          scope: readScope,
          request: { path: eventPath(eventIdOf(config.eventId)), headers: textBody },
        });
        return { output: eventOf(event, timeZoneOf(config.timeZone)) };
      },
    },
    create_event: {
      label: "Create Event",
      description: "Add a timed or all-day event to a calendar, and invite people to it.",
      keyPrefix: "outlook_cal_create",
      install: "account",
      docs: {
        result: `${eventDocs} Outlook emails an invitation to every attendee.`,
      },
      output: eventOutput,
      sample: outlookCalendarSamples.event,
      config: z.object({
        calendar: z.json().default(""),
        subject: z.json().default(""),
        allDay: z.enum(choices).default("no"),
        start: z.json().default(""),
        end: z.json().default(""),
        timeZone: z.json().default(""),
        description: z.json().default(""),
        location: z.json().default(""),
        attendees: z.json().default(""),
        onlineMeeting: z.enum(choices).default("no"),
        showAs: z.enum(["default", ...showAsValues]).default("default"),
        isPrivate: z.enum(choices).default("no"),
      }),
      fields: [
        calendarField,
        { kind: "text", name: "subject", label: "Title", placeholder: "Project kickoff" },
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
          help: "A date and time (2026-01-15T09:00:00Z, or 2026-01-15T09:00 with Time zone), or YYYY-MM-DD for an all-day event.",
        },
        {
          kind: "text",
          name: "end",
          label: "End",
          placeholder: "2026-01-15T10:00:00Z",
          help: "Required for timed events. For an all-day event, the day after its last day. Leave empty for a single day.",
        },
        {
          ...timeZoneField,
          help: "Optional. Used for times without an offset such as Z or -05:00, and for the times in the result. Set it for all-day events, which Outlook pins to a time zone.",
        },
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
          placeholder: "Room 4B",
          help: "Optional.",
        },
        {
          kind: "text",
          name: "attendees",
          label: "Attendees",
          placeholder: "ada@example.com, Grace Hopper <grace@example.com>",
          help: "Optional. Email addresses separated by commas or newlines, or a JSON list. Outlook emails each one an invitation.",
        },
        {
          kind: "select",
          name: "onlineMeeting",
          label: "Teams meeting",
          options: [
            { value: "no", label: "Do not add" },
            { value: "yes", label: "Add a Teams meeting link" },
          ],
          help: "Needs a work or school account with Teams.",
        },
        {
          kind: "select",
          name: "showAs",
          label: "Show as",
          options: [{ value: "default", label: "Outlook default" }, ...showAsOptions],
        },
        {
          kind: "select",
          name: "isPrivate",
          label: "Private",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes, hide the details from others" },
          ],
        },
      ],
      validate: (config) => {
        if (isBlank(config.subject)) return "Enter an event title.";
        if (isBlank(config.start)) return "Enter a start date or time.";
        return config.allDay !== "yes" && isBlank(config.end) ? "Enter an end time." : null;
      },
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const call = { http, installed, saveInstalled, signal };
        const subject = requiredTextOf(config.subject, "an event title");
        const timeZone = timeZoneOf(config.timeZone);
        const allDay = config.allDay === "yes";
        let times: JsonRecord;
        if (allDay) {
          times = { ...allDayRangeOf(config.start, config.end, timeZone), isAllDay: true };
        } else {
          const start = requiredInstantOf(config.start, "Start", timeZone);
          const end = requiredInstantOf(config.end, "End", timeZone);
          if (Date.parse(end) <= Date.parse(start)) throw new Error("End must be after Start.");
          times = { start: graphTimeOf(start), end: graphTimeOf(end) };
        }
        const description = optionalTextOf(config.description);
        const location = optionalTextOf(config.location);
        const attendees = graphAttendeesOf(config.attendees);
        const base = await calendarPathOf(call, config.calendar);
        const created = await callCalendar({
          ...call,
          scope: writeScope,
          request: {
            method: "POST",
            path: `${base}/events`,
            headers: textBody,
            json: {
              subject,
              ...times,
              ...(description !== null
                ? { body: { contentType: "text", content: description } }
                : {}),
              ...(location !== null ? { location: { displayName: location } } : {}),
              ...(attendees ? { attendees } : {}),
              ...(config.onlineMeeting === "yes"
                ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" }
                : {}),
              ...(config.showAs !== "default" ? { showAs: config.showAs } : {}),
              ...(config.isPrivate === "yes" ? { sensitivity: "private" } : {}),
            },
          },
        });
        return { output: eventOf(created, timeZone) };
      },
    },
    update_event: {
      label: "Update Event",
      description: "Change the title, time, location, description or attendees of an event.",
      keyPrefix: "outlook_cal_update",
      install: "account",
      docs: {
        result: `${eventDocs} Fields you leave empty keep their current value. Outlook emails the attendees when a meeting you organize changes.`,
      },
      output: eventOutput,
      sample: outlookCalendarSamples.event,
      config: z.object({
        eventId: z.json().default(""),
        subject: z.json().default(""),
        start: z.json().default(""),
        end: z.json().default(""),
        timeZone: z.json().default(""),
        description: z.json().default(""),
        location: z.json().default(""),
        attendeesMode: z.enum(["keep", "add", "replace", "clear"]).default("keep"),
        attendees: z.json().default(""),
        showAs: z.enum(["keep", ...showAsValues]).default("keep"),
      }),
      fields: [
        eventIdField,
        { kind: "text", name: "subject", label: "Title", help: "Optional." },
        {
          kind: "text",
          name: "start",
          label: "Start",
          placeholder: "2026-01-15T09:00:00Z",
          help: "Optional. A date and time, or YYYY-MM-DD to make it an all-day event.",
        },
        {
          kind: "text",
          name: "end",
          label: "End",
          placeholder: "2026-01-15T10:00:00Z",
          help: "Optional. An all-day event needs both Start and End, as dates.",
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
          name: "showAs",
          label: "Show as",
          options: [{ value: "keep", label: "Keep current" }, ...showAsOptions],
        },
      ],
      validate: (config) => {
        if (isBlank(config.eventId)) return "Enter an event ID.";
        const needsAttendees = config.attendeesMode === "add" || config.attendeesMode === "replace";
        if (needsAttendees && isBlank(config.attendees)) return "Enter at least one attendee.";
        const hasChange =
          !isBlank(config.subject) ||
          !isBlank(config.start) ||
          !isBlank(config.end) ||
          !isBlank(config.description) ||
          !isBlank(config.location) ||
          config.attendeesMode !== "keep" ||
          config.showAs !== "keep";
        return hasChange ? null : "Choose at least one field to update.";
      },
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const call = { http, installed, saveInstalled, signal };
        const path = eventPath(eventIdOf(config.eventId));
        const timeZone = timeZoneOf(config.timeZone);
        const subject = optionalTextOf(config.subject);
        const description = optionalTextOf(config.description);
        const location = optionalTextOf(config.location);
        const hasStart = !isBlank(config.start);
        const hasEnd = !isBlank(config.end);

        const payload: JsonRecord = {};
        if (subject !== null) payload.subject = subject;
        if (description !== null) payload.body = { contentType: "text", content: description };
        if (location !== null) payload.location = { displayName: location };
        if (config.showAs !== "keep") payload.showAs = config.showAs;

        const startIsDate = hasStart && isDateOnlyValue(config.start);
        const endIsDate = hasEnd && isDateOnlyValue(config.end);
        if (startIsDate || endIsDate) {
          if (!startIsDate || !endIsDate) {
            throw new Error("An all-day event needs both Start and End as YYYY-MM-DD dates.");
          }
          Object.assign(payload, allDayRangeOf(config.start, config.end, timeZone), {
            isAllDay: true,
          });
        } else {
          const start = instantOf(config.start, "Start", timeZone);
          const end = instantOf(config.end, "End", timeZone);
          if (start && end && Date.parse(end) <= Date.parse(start)) {
            throw new Error("End must be after Start.");
          }
          if (start) payload.start = graphTimeOf(start);
          if (end) payload.end = graphTimeOf(end);
          if (start && end) payload.isAllDay = false;
        }

        if (config.attendeesMode === "clear") {
          payload.attendees = [];
        } else if (config.attendeesMode !== "keep") {
          const requested = graphAttendeesOf(config.attendees);
          if (!requested) throw new Error("Enter at least one attendee.");
          const addressOf = (attendee: JsonValue) =>
            stringOf(recordOf(recordOf(attendee).emailAddress).address)?.toLowerCase() ?? "";
          const existing = await callCalendar({
            ...call,
            scope: readScope,
            request: { path, query: { $select: "attendees" } },
          });
          const current = Array.isArray(recordOf(existing).attendees)
            ? (recordOf(existing).attendees as JsonValue[]).filter(isRecord)
            : [];
          const known = new Map(current.map((attendee) => [addressOf(attendee), attendee]));
          payload.attendees =
            config.attendeesMode === "replace"
              ? requested.map((attendee) => ({ ...known.get(addressOf(attendee)), ...attendee }))
              : [...current, ...requested.filter((attendee) => !known.has(addressOf(attendee)))];
        }

        if (Object.keys(payload).length === 0) {
          throw new Error("Choose at least one field to update.");
        }
        const updated = await callCalendar({
          ...call,
          scope: writeScope,
          request: { method: "PATCH", path, headers: textBody, json: payload },
        });
        return { output: eventOf(updated, timeZone) };
      },
    },
    delete_event: {
      label: "Delete Event",
      description: "Remove an event from the calendar, or cancel a meeting you organize.",
      keyPrefix: "outlook_cal_delete",
      install: "account",
      docs: {
        result:
          "{ deleted, eventId, notified }. With a cancellation message, the meeting is cancelled and the message is emailed to the attendees, which only its organizer can do. Without one the event is removed from this calendar.",
      },
      output: deletedOutput,
      sample: outlookCalendarSamples.deleted,
      config: z.object({
        eventId: z.json().default(""),
        message: z.json().default(""),
      }),
      fields: [
        eventIdField,
        {
          kind: "textarea",
          name: "message",
          label: "Cancellation message",
          rows: 3,
          placeholder: "Something came up. I will send a new time.",
          help: "Optional. For a meeting you organize: cancels it and emails this note to the attendees.",
        },
      ],
      validate: (config) => (isBlank(config.eventId) ? "Enter an event ID." : null),
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const path = eventPath(eventIdOf(config.eventId));
        const message = optionalTextOf(config.message);
        await callCalendar({
          http,
          installed,
          saveInstalled,
          signal,
          scope: writeScope,
          request:
            message === null
              ? { method: "DELETE", path }
              : { method: "POST", path: `${path}/cancel`, json: { comment: message } },
        });
        return {
          output: {
            deleted: true,
            eventId: textOf(config.eventId).trim(),
            notified: message !== null,
          },
        };
      },
    },
    respond_to_event: {
      label: "Respond to Event",
      description: "Accept, tentatively accept or decline a meeting invitation.",
      keyPrefix: "outlook_cal_rsvp",
      install: "account",
      docs: {
        result:
          "{ eventId, response, organizerNotified }. Declining removes the event from the calendar. The organizer of a meeting cannot answer it.",
      },
      output: responseOutput,
      sample: outlookCalendarSamples.response,
      config: z.object({
        eventId: z.json().default(""),
        response: z.enum(responses).default("accepted"),
        comment: z.json().default(""),
        notify: z.enum(choices).default("yes"),
      }),
      fields: [
        eventIdField,
        {
          kind: "select",
          name: "response",
          label: "Response",
          options: [
            { value: "accepted", label: "Accept" },
            { value: "tentative", label: "Tentative" },
            { value: "declined", label: "Decline" },
          ],
        },
        {
          kind: "text",
          name: "comment",
          label: "Note",
          help: "Optional. Sent to the organizer with the response.",
        },
        {
          kind: "select",
          name: "notify",
          label: "Tell the organizer",
          options: [
            { value: "yes", label: "Yes, send the response" },
            { value: "no", label: "No, only update my calendar" },
          ],
        },
      ],
      validate: (config) => (isBlank(config.eventId) ? "Enter an event ID." : null),
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const comment = optionalTextOf(config.comment);
        const sendResponse = config.notify === "yes";
        await callCalendar({
          http,
          installed,
          saveInstalled,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            path: `${eventPath(eventIdOf(config.eventId))}/${responsePaths[config.response]}`,
            json: { sendResponse, ...(comment !== null ? { comment } : {}) },
          },
        });
        return {
          output: {
            eventId: textOf(config.eventId).trim(),
            response: config.response,
            organizerNotified: sendResponse,
          },
        };
      },
    },
    check_availability: {
      label: "Check Availability",
      description: "See when you or other people are busy in a time range.",
      keyPrefix: "outlook_cal_freebusy",
      install: "account",
      docs: {
        result:
          "{ from, until, available, busyCount, schedules }. Each schedule is { person, busy: [{ start, end, status }], error }. available is true when nobody is busy and every lookup worked. Events shown as free do not count as busy. Without People it checks every event on your default calendar. Checking other people needs a work or school account.",
      },
      output: availabilityOutput,
      sample: outlookCalendarSamples.availability,
      config: z.object({
        people: z.json().default(""),
        from: z.json().default(""),
        until: z.json().default(""),
        timeZone: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "people",
          label: "People",
          placeholder: "ada@example.com, grace@example.com",
          help: "Optional. Email addresses of people or rooms in your organization. Leave empty to check your own calendar. Needs a work or school account.",
        },
        {
          kind: "text",
          name: "from",
          label: "From",
          placeholder: "2026-01-15T09:00:00Z",
          help: "The start of the time range, as YYYY-MM-DD or a date and time.",
        },
        {
          kind: "text",
          name: "until",
          label: "Until",
          placeholder: "2026-01-15T17:00:00Z",
          help: "The end of the time range.",
        },
        timeZoneField,
      ],
      validate: (config) => {
        if (isBlank(config.from)) return "Enter the start of the time range.";
        return isBlank(config.until) ? "Enter the end of the time range." : null;
      },
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const call = { http, installed, saveInstalled, signal };
        const timeZone = timeZoneOf(config.timeZone);
        const from = requiredInstantOf(config.from, "From", timeZone);
        const until = requiredInstantOf(config.until, "Until", timeZone);
        if (Date.parse(until) <= Date.parse(from)) throw new Error("Until must be after From.");
        const people = peopleOf(config.people);
        let schedules: { person: string; busy: BusyBlock[]; error: string | null }[];
        if (people.length === 0) {
          const own = await ownBusyOf(call, { from, until }, timeZone);
          schedules = [{ person: installed?.account?.trim() || "me", ...own }];
        } else {
          const listed = await callCalendar({
            ...call,
            scope: readScope,
            request: {
              method: "POST",
              path: "/calendar/getSchedule",
              json: {
                schedules: people,
                startTime: graphTimeOf(from),
                endTime: graphTimeOf(until),
                availabilityViewInterval: 30,
              },
            },
          });
          const found = listOf(listed).map(recordOf);
          schedules = people.map((person) => {
            const schedule = found.find(
              (item) => stringOf(item.scheduleId)?.toLowerCase() === person.toLowerCase(),
            );
            const items = Array.isArray(schedule?.scheduleItems) ? schedule.scheduleItems : [];
            return {
              person,
              busy: items.flatMap((item) =>
                busyBlockOf(item, showAsOf(stringOf(recordOf(item).status)), false, timeZone),
              ),
              error: schedule
                ? stringOf(recordOf(schedule.error).message)
                : "Outlook did not return this person's schedule.",
            };
          });
        }
        const busyCount = schedules.reduce((total, schedule) => total + schedule.busy.length, 0);
        return {
          output: {
            from: zonedTextOf(Date.parse(from), timeZone),
            until: zonedTextOf(Date.parse(until), timeZone),
            available: busyCount === 0 && schedules.every((schedule) => schedule.error === null),
            busyCount,
            schedules,
          },
        };
      },
    },
    list_calendars: {
      label: "List Calendars",
      description: "List the calendars in the Outlook account.",
      keyPrefix: "outlook_cal_calendars",
      install: "account",
      docs: {
        result:
          "{ calendars, count }. Each calendar is { id, name, isDefault, canEdit, color, owner }.",
      },
      output: calendarsOutput,
      sample: outlookCalendarSamples.calendars,
      config: z.object({}),
      fields: [],
      run: async ({ installed, saveInstalled, http, signal }) => {
        const calendars = await calendarsOf({ http, installed, saveInstalled, signal });
        return { output: { calendars, count: calendars.length } };
      },
    },
  },
});
