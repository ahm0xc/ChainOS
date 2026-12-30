import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import { tokenOf } from "./api.ts";
import {
  accountOf,
  apiBase,
  callCalendly,
  listAll,
  listOf,
  maxListResults,
  recordOf,
  resourceOf,
  stringOf,
} from "./api.ts";
import type { CalendlyCall } from "./api.ts";
import {
  activeFilters,
  answersOf,
  eventIdOf,
  eventStatuses,
  eventTypeIdOf,
  eventTypeUriOf,
  futureRangeOf,
  guestsOf,
  inviteeRefOf,
  inviteeUriOf,
  isBlank,
  limitOf,
  locationKinds,
  locationKindsWithValue,
  noShowIdOf,
  optionalText,
  orders,
  owners,
  requiredText,
  reschedules,
  timeOf,
} from "./input.ts";
import {
  availableTimesOutput,
  busyTimesOutput,
  canceledOutput,
  eventOutput,
  eventTypesOutput,
  eventsOutput,
  inviteeOutput,
  inviteesOutput,
  linkOutput,
  meetingOutput,
  noShowOutput,
  removedNoShowOutput,
  submissionOutput,
} from "./outputs.ts";
import { calendlySamples } from "./samples.ts";
import { calendlySetup } from "./setup.ts";
import {
  availableTimeOf,
  busyTimeOf,
  eventOf,
  eventTypeOf,
  idFromUri,
  inviteeOf,
} from "./shape.ts";
import { pollNewMeetings } from "./triggers.ts";
import {
  createSubscription,
  meetingPayloadOf,
  parseDelivery,
  removeSubscription,
  submissionPayloadOf,
} from "./webhook.ts";

const defaultLimit = 100;

const intervals = ["1", "5", "15", "30", "60"] as const;

const pairSchema = z.object({ key: z.json(), value: z.json() });

const limitConfig = z.json().default(String(defaultLimit));

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const eventField: FieldSpec = {
  kind: "text",
  name: "event",
  label: "Event",
  placeholder: "{{ trigger.eventUri }}",
  help: "The ID or the address of the scheduled event.",
};

const inviteeField: FieldSpec = {
  kind: "text",
  name: "invitee",
  label: "Invitee",
  placeholder: "{{ trigger.uri }}",
  help: "The address of the invitee, or its ID together with the event.",
};

const inviteeEventField: FieldSpec = {
  ...eventField,
  help: "Only needed when Invitee is a bare ID.",
};

const eventTypeField: FieldSpec = {
  kind: "text",
  name: "eventType",
  label: "Event type",
  placeholder: "https://api.calendly.com/event_types/…",
  help: "The ID or the address of the event type. List Event Types returns them.",
};

const eventTypeFilterField: FieldSpec = {
  ...eventTypeField,
  help: "Optional. Only meetings of this event type. List Event Types returns the IDs.",
};

const ownerOptions = [
  { value: "user", label: "My meetings" },
  { value: "organization", label: "The whole organization" },
];

const scopeField: FieldSpec = {
  kind: "select",
  name: "scope",
  label: "Watch",
  options: ownerOptions,
  help: "The whole organization needs a token of an owner or admin.",
};

const reschedulesField: FieldSpec = {
  kind: "select",
  name: "reschedules",
  label: "Reschedules",
  options: [
    { value: "include", label: "Include them" },
    { value: "skip", label: "Skip them" },
  ],
};

const fromField: FieldSpec = {
  kind: "text",
  name: "from",
  label: "From",
  placeholder: "2026-03-01T00:00:00Z",
};

const toField: FieldSpec = {
  kind: "text",
  name: "to",
  label: "To",
  placeholder: "2026-03-07T00:00:00Z",
};

type Context = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

function callOf({ http, installed, signal }: Context): CalendlyCall {
  return { http, values: installed, signal };
}

async function ownerQueryOf(
  call: CalendlyCall,
  owner: (typeof owners)[number],
): Promise<Record<string, string>> {
  const account = await accountOf(call);
  return owner === "user" ? { user: account.uri } : { organization: account.organization };
}

function requireEvent(config: Record<string, JsonValue>) {
  return isBlank(config.event) ? "Enter an event." : null;
}

function requireEventType(config: Record<string, JsonValue>) {
  return isBlank(config.eventType) ? "Enter an event type." : null;
}

function requireInvitee(config: Record<string, JsonValue>) {
  return isBlank(config.invitee) ? "Enter an invitee." : null;
}

const meetingDocs =
  "The invitee's { id, uri, email, name, answers, questionsAndAnswers, tracking, cancelUrl, rescheduleUrl, ... } with event, the meeting's { id, name, startTime, endTime, location, hosts, guests, ... }.";

const rescheduleDocs =
  "isReschedule is true when the delivery is part of a reschedule. oldInviteeUri and newInviteeUri link the two bookings.";

export const calendlyPlugin = definePlugin({
  id: "calendly",
  name: "Calendly",
  description: "React to bookings and cancellations, and manage meetings and availability.",
  icon: "Calendar",
  hosts: ["api.calendly.com"],
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${tokenOf(values)}` } }),
      label: "Calendly account",
      description: "Use your meetings, event types and availability with a personal access token.",
      setupGuide: "/plugins/calendly/#set-up",
      setup: calendlySetup,
      fields: [{ kind: "secret", name: "token", label: "Personal access token" }],
      test: async ({ values, http, signal }) => {
        const { name, email } = await accountOf({ http, values, signal });
        const who = name && email ? `${name} (${email})` : (name ?? email);
        return who ? `Connected to Calendly as ${who}.` : "Connected to Calendly.";
      },
    },
  },
  triggers: {
    meeting_booked: {
      kind: "webhook",
      label: "Meeting Booked",
      description: "Start the workflow when someone books a meeting.",
      keyPrefix: "calendly_booked",
      install: "token",
      docs: { result: `${meetingDocs} ${rescheduleDocs}` },
      output: meetingOutput,
      sample: calendlySamples.booked,
      config: z.object({
        scope: z.enum(owners).default("user"),
        eventType: z.json().default(""),
        reschedules: z.enum(reschedules).default("include"),
      }),
      fields: [scopeField, eventTypeFilterField, reschedulesField],
      enable: (context) => createSubscription(context, "invitee.created", context.config.scope),
      disable: removeSubscription,
      parse: ({ request, config, state }) =>
        parseDelivery(request, state, "invitee.created", meetingPayloadOf(config)),
    },
    meeting_canceled: {
      kind: "webhook",
      label: "Meeting Canceled",
      description: "Start the workflow when a meeting is canceled.",
      keyPrefix: "calendly_canceled",
      install: "token",
      docs: { result: `${meetingDocs} cancellation says who canceled and why. ${rescheduleDocs}` },
      output: meetingOutput,
      sample: calendlySamples.canceled,
      config: z.object({
        scope: z.enum(owners).default("user"),
        eventType: z.json().default(""),
        reschedules: z.enum(reschedules).default("skip"),
      }),
      fields: [scopeField, eventTypeFilterField, reschedulesField],
      enable: (context) => createSubscription(context, "invitee.canceled", context.config.scope),
      disable: removeSubscription,
      parse: ({ request, config, state }) =>
        parseDelivery(request, state, "invitee.canceled", meetingPayloadOf(config)),
    },
    invitee_no_show: {
      kind: "webhook",
      label: "Invitee Marked No-Show",
      description: "Start the workflow when a host marks an invitee as a no-show.",
      keyPrefix: "calendly_no_show",
      install: "token",
      docs: { result: `${meetingDocs} noShow holds the no-show mark.` },
      output: meetingOutput,
      sample: calendlySamples.noShowed,
      config: z.object({
        scope: z.enum(owners).default("user"),
        eventType: z.json().default(""),
      }),
      fields: [scopeField, eventTypeFilterField],
      enable: (context) =>
        createSubscription(context, "invitee_no_show.created", context.config.scope),
      disable: removeSubscription,
      parse: ({ request, config, state }) =>
        parseDelivery(request, state, "invitee_no_show.created", meetingPayloadOf(config)),
    },
    routing_form_submitted: {
      kind: "webhook",
      label: "Routing Form Submitted",
      description: "Start the workflow when someone submits a routing form of your organization.",
      keyPrefix: "calendly_routing_form",
      install: "token",
      docs: {
        result:
          "{ id, uri, routingFormId, answers, questionsAndAnswers, tracking, result, submitterUri, createdAt, ... }.",
      },
      output: submissionOutput,
      sample: calendlySamples.submission,
      config: z.object({}),
      fields: [],
      enable: (context) =>
        createSubscription(context, "routing_form_submission.created", "organization"),
      disable: removeSubscription,
      parse: ({ request, state }) =>
        parseDelivery(request, state, "routing_form_submission.created", submissionPayloadOf),
    },
    new_meeting: {
      kind: "poll",
      label: "New Meeting",
      description: "Check for newly booked meetings, without a webhook.",
      keyPrefix: "calendly_new_meeting",
      install: "token",
      docs: {
        result: `${meetingDocs} ${rescheduleDocs} A group event starts one run, with its first invitee.`,
      },
      output: meetingOutput,
      sample: calendlySamples.booked,
      config: z.object({
        eventType: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        eventTypeFilterField,
        {
          kind: "select",
          name: "interval",
          label: "Check every",
          options: intervals.map((value) => ({
            value,
            label: value === "1" ? "1 minute" : `${value} minutes`,
          })),
        },
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async (context) =>
        pollNewMeetings(callOf(context), {
          eventType: context.config.eventType,
          state: context.state,
          limit: context.limit,
        }),
    },
  },
  actions: {
    list_event_types: {
      label: "List Event Types",
      description: "Get the event types that can be booked.",
      keyPrefix: "calendly_event_types",
      install: "token",
      docs: {
        result:
          "{ count, hasMore, items }. Each item is { id, uri, name, active, schedulingUrl, duration, kind, questions, ... }.",
      },
      output: eventTypesOutput,
      sample: calendlySamples.list_event_types,
      config: z.object({
        scope: z.enum(owners).default("user"),
        active: z.enum(activeFilters).default("active"),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "select",
          name: "scope",
          label: "Owner",
          options: [
            { value: "user", label: "Me" },
            { value: "organization", label: "The whole organization" },
          ],
        },
        {
          kind: "select",
          name: "active",
          label: "Show",
          options: [
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
            { value: "all", label: "All" },
          ],
        },
        limitField,
      ],
      run: async (context) => {
        const { config } = context;
        const max = limitOf(config.limit, defaultLimit);
        const call = callOf(context);
        const { items, hasMore } = await listAll(
          call,
          {
            url: `${apiBase}/event_types`,
            query: {
              ...(await ownerQueryOf(call, config.scope)),
              ...(config.active === "all" ? {} : { active: String(config.active === "active") }),
            },
          },
          max,
        );
        return { output: { count: items.length, hasMore, items: items.map(eventTypeOf) } };
      },
    },
    list_events: {
      label: "List Scheduled Events",
      description: "Find booked meetings by status, time and invitee.",
      keyPrefix: "calendly_events",
      install: "token",
      docs: {
        result:
          "{ count, hasMore, items }. Each item is { id, uri, name, status, startTime, endTime, location, hosts, ... }.",
      },
      output: eventsOutput,
      sample: calendlySamples.list_events,
      config: z.object({
        scope: z.enum(owners).default("user"),
        status: z.enum(eventStatuses).default("any"),
        from: z.json().default(""),
        to: z.json().default(""),
        email: z.json().default(""),
        order: z.enum(orders).default("asc"),
        limit: limitConfig,
      }),
      fields: [
        { ...scopeField, label: "Meetings of" },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any" },
            { value: "active", label: "Active" },
            { value: "canceled", label: "Canceled" },
          ],
        },
        { ...fromField, label: "Starts after", help: "Optional." },
        { ...toField, label: "Starts before", help: "Optional." },
        {
          kind: "text",
          name: "email",
          label: "Invitee email",
          placeholder: "ada@example.com",
          help: "Optional.",
        },
        {
          kind: "select",
          name: "order",
          label: "Order",
          options: [
            { value: "asc", label: "Earliest first" },
            { value: "desc", label: "Latest first" },
          ],
        },
        limitField,
      ],
      run: async (context) => {
        const { config } = context;
        const max = limitOf(config.limit, defaultLimit);
        const from = timeOf(config.from, "Starts after");
        const to = timeOf(config.to, "Starts before");
        const email = optionalText(config.email);
        const call = callOf(context);
        const { items, hasMore } = await listAll(
          call,
          {
            url: `${apiBase}/scheduled_events`,
            query: {
              ...(await ownerQueryOf(call, config.scope)),
              sort: `start_time:${config.order}`,
              ...(config.status === "any" ? {} : { status: config.status }),
              ...(from ? { min_start_time: from } : {}),
              ...(to ? { max_start_time: to } : {}),
              ...(email ? { invitee_email: email } : {}),
            },
          },
          max,
        );
        return { output: { count: items.length, hasMore, items: items.map(eventOf) } };
      },
    },
    get_event: {
      label: "Get Scheduled Event",
      description: "Get one booked meeting.",
      keyPrefix: "calendly_event",
      install: "token",
      docs: {
        result: "{ id, uri, name, status, startTime, endTime, location, hosts, guests, ... }.",
      },
      output: eventOutput,
      sample: calendlySamples.get_event,
      config: z.object({ event: z.json().default("") }),
      fields: [eventField],
      validate: requireEvent,
      run: async (context) => {
        const event = await resourceOf(callOf(context), {
          url: `${apiBase}/scheduled_events/${eventIdOf(context.config.event)}`,
          missing: "that event",
        });
        return { output: eventOf(event) };
      },
    },
    list_invitees: {
      label: "List Event Invitees",
      description: "Get the people booked on a meeting.",
      keyPrefix: "calendly_invitees",
      install: "token",
      docs: {
        result:
          "{ count, hasMore, items }. Each item is { id, uri, email, name, status, answers, ... }.",
      },
      output: inviteesOutput,
      sample: calendlySamples.list_invitees,
      config: z.object({
        event: z.json().default(""),
        status: z.enum(eventStatuses).default("any"),
        email: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        eventField,
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any" },
            { value: "active", label: "Active" },
            { value: "canceled", label: "Canceled" },
          ],
        },
        { kind: "text", name: "email", label: "Email", help: "Optional." },
        limitField,
      ],
      validate: requireEvent,
      run: async (context) => {
        const { config } = context;
        const email = optionalText(config.email);
        const { items, hasMore } = await listAll(
          callOf(context),
          {
            url: `${apiBase}/scheduled_events/${eventIdOf(config.event)}/invitees`,
            query: {
              ...(config.status === "any" ? {} : { status: config.status }),
              ...(email ? { email } : {}),
            },
            missing: "that event",
          },
          limitOf(config.limit, defaultLimit),
        );
        return { output: { count: items.length, hasMore, items: items.map(inviteeOf) } };
      },
    },
    get_invitee: {
      label: "Get Invitee",
      description: "Get one invitee with their answers, tracking and links.",
      keyPrefix: "calendly_invitee",
      install: "token",
      docs: {
        result:
          "{ id, uri, email, name, answers, questionsAndAnswers, tracking, cancelUrl, rescheduleUrl, noShow, ... }.",
      },
      output: inviteeOutput,
      sample: calendlySamples.get_invitee,
      config: z.object({ invitee: z.json().default(""), event: z.json().default("") }),
      fields: [inviteeField, inviteeEventField],
      validate: requireInvitee,
      run: async (context) => {
        const ref = inviteeRefOf(context.config.invitee, context.config.event);
        const invitee = await resourceOf(callOf(context), {
          url: inviteeUriOf(ref),
          missing: "that invitee",
        });
        return { output: inviteeOf(invitee) };
      },
    },
    cancel_event: {
      label: "Cancel Scheduled Event",
      description: "Cancel a booked meeting.",
      keyPrefix: "calendly_cancel",
      install: "token",
      docs: { result: "{ eventId, canceled, canceledBy, reason, cancelerType, createdAt }." },
      output: canceledOutput,
      sample: calendlySamples.cancel_event,
      config: z.object({ event: z.json().default(""), reason: z.json().default("") }),
      fields: [
        eventField,
        { kind: "textarea", name: "reason", label: "Reason", rows: 2, help: "Optional." },
      ],
      validate: requireEvent,
      run: async (context) => {
        const eventId = eventIdOf(context.config.event);
        const reason = optionalText(context.config.reason);
        const result = await resourceOf(callOf(context), {
          method: "POST",
          url: `${apiBase}/scheduled_events/${eventId}/cancellation`,
          json: reason ? { reason } : {},
          missing: "that event",
        });
        return {
          output: {
            eventId,
            canceled: true,
            canceledBy: stringOf(result.canceled_by),
            reason: stringOf(result.reason),
            cancelerType: stringOf(result.canceler_type),
            createdAt: stringOf(result.created_at),
          },
        };
      },
    },
    create_link: {
      label: "Create Scheduling Link",
      description: "Make a booking link that works once.",
      keyPrefix: "calendly_link",
      install: "token",
      docs: { result: "{ bookingUrl, eventTypeId, eventTypeUri }." },
      output: linkOutput,
      sample: calendlySamples.create_link,
      config: z.object({ eventType: z.json().default("") }),
      fields: [eventTypeField],
      validate: requireEventType,
      run: async (context) => {
        const eventTypeUri = eventTypeUriOf(context.config.eventType);
        const link = await resourceOf(callOf(context), {
          method: "POST",
          url: `${apiBase}/scheduling_links`,
          json: { max_event_count: 1, owner: eventTypeUri, owner_type: "EventType" },
          missing: "that event type",
        });
        return {
          output: {
            bookingUrl: stringOf(link.booking_url),
            eventTypeId: idFromUri(eventTypeUri),
            eventTypeUri,
          },
        };
      },
    },
    available_times: {
      label: "Get Available Times",
      description: "Get the open times of an event type.",
      keyPrefix: "calendly_available",
      install: "token",
      docs: {
        result:
          "{ count, items }. Each item is { startTime, status, inviteesRemaining, schedulingUrl }.",
      },
      output: availableTimesOutput,
      sample: calendlySamples.available_times,
      config: z.object({
        eventType: z.json().default(""),
        from: z.json().default(""),
        to: z.json().default(""),
      }),
      fields: [
        eventTypeField,
        { ...fromField, help: "Optional. A future time. Default is now." },
        { ...toField, help: "Optional. At most 31 days after From. Default is 7 days after." },
      ],
      validate: requireEventType,
      run: async (context) => {
        const { config } = context;
        const body = await callCalendly(callOf(context), {
          url: `${apiBase}/event_type_available_times`,
          query: {
            event_type: eventTypeUriOf(config.eventType),
            ...futureRangeOf(config.from, config.to, 31),
          },
          missing: "that event type",
        });
        const items = listOf(recordOf(body).collection).map(availableTimeOf);
        return { output: { count: items.length, items } };
      },
    },
    busy_times: {
      label: "Get Busy Times",
      description: "Get the times you are already taken.",
      keyPrefix: "calendly_busy",
      install: "token",
      docs: {
        result: "{ count, items }. Each item is { type, startTime, endTime, eventId, ... }.",
      },
      output: busyTimesOutput,
      sample: calendlySamples.busy_times,
      config: z.object({ from: z.json().default(""), to: z.json().default("") }),
      fields: [
        { ...fromField, help: "Optional. A future time. Default is now." },
        { ...toField, help: "Optional. At most 7 days after From. Default is 7 days after." },
      ],
      run: async (context) => {
        const { config } = context;
        const range = futureRangeOf(config.from, config.to, 7);
        const call = callOf(context);
        const { uri } = await accountOf(call);
        const body = await callCalendly(call, {
          url: `${apiBase}/user_busy_times`,
          query: { user: uri, ...range },
        });
        const items = listOf(recordOf(body).collection).map(busyTimeOf);
        return { output: { count: items.length, items } };
      },
    },
    mark_no_show: {
      label: "Mark No-Show",
      description: "Mark an invitee as a no-show.",
      keyPrefix: "calendly_mark_no_show",
      install: "token",
      docs: { result: "{ id, uri, inviteeId, inviteeUri, createdAt }." },
      output: noShowOutput,
      sample: calendlySamples.mark_no_show,
      config: z.object({ invitee: z.json().default(""), event: z.json().default("") }),
      fields: [inviteeField, inviteeEventField],
      validate: requireInvitee,
      run: async (context) => {
        const ref = inviteeRefOf(context.config.invitee, context.config.event);
        const inviteeUri = inviteeUriOf(ref);
        const noShow = await resourceOf(callOf(context), {
          method: "POST",
          url: `${apiBase}/invitee_no_shows`,
          json: { invitee: inviteeUri },
          missing: "that invitee",
        });
        return {
          output: {
            id: idFromUri(noShow.uri),
            uri: stringOf(noShow.uri),
            inviteeId: ref.inviteeId,
            inviteeUri,
            createdAt: stringOf(noShow.created_at),
          },
        };
      },
    },
    remove_no_show: {
      label: "Remove No-Show",
      description: "Take back a no-show mark.",
      keyPrefix: "calendly_remove_no_show",
      install: "token",
      docs: { result: "{ id, removed }." },
      output: removedNoShowOutput,
      sample: calendlySamples.remove_no_show,
      config: z.object({ noShow: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "noShow",
          label: "No-show",
          placeholder: "{{ calendly_invitee.noShow.uri }}",
          help: "The ID or the address of the no-show, from Mark No-Show or Get Invitee.",
        },
      ],
      validate: (config) => (isBlank(config.noShow) ? "Enter a no-show." : null),
      run: async (context) => {
        const id = noShowIdOf(context.config.noShow);
        await callCalendly(callOf(context), {
          method: "DELETE",
          url: `${apiBase}/invitee_no_shows/${id}`,
          missing: "that no-show",
        });
        return { output: { id, removed: true } };
      },
    },
    book_meeting: {
      label: "Book Meeting",
      description: "Book an open time for someone.",
      keyPrefix: "calendly_booking",
      install: "token",
      docs: {
        result:
          "The new invitee, { id, uri, eventId, eventUri, email, name, cancelUrl, rescheduleUrl, ... }.",
      },
      output: inviteeOutput,
      sample: calendlySamples.book_meeting,
      config: z.object({
        eventType: z.json().default(""),
        startTime: z.json().default(""),
        name: z.json().default(""),
        email: z.json().default(""),
        timezone: z.json().default("UTC"),
        locationKind: z.enum(locationKinds).default("default"),
        location: z.json().default(""),
        questions: z.array(pairSchema).default([]),
        guests: z.json().default(""),
        phone: z.json().default(""),
      }),
      fields: [
        eventTypeField,
        {
          kind: "text",
          name: "startTime",
          label: "Start time",
          placeholder: "2026-03-05T14:00:00Z",
          help: "An open time, as Get Available Times returns it.",
        },
        { kind: "text", name: "name", label: "Invitee name", placeholder: "Ada Lovelace" },
        { kind: "text", name: "email", label: "Invitee email", placeholder: "ada@example.com" },
        { kind: "timezone", name: "timezone", label: "Invitee time zone" },
        {
          kind: "select",
          name: "locationKind",
          label: "Location",
          options: [
            { value: "default", label: "Not set" },
            { value: "physical", label: "In person" },
            { value: "outbound_call", label: "Host calls the invitee" },
            { value: "inbound_call", label: "Invitee calls the host" },
            { value: "zoom_conference", label: "Zoom" },
            { value: "google_conference", label: "Google Meet" },
            { value: "microsoft_teams_conference", label: "Microsoft Teams" },
            { value: "gotomeeting_conference", label: "GoTo Meeting" },
            { value: "webex_conference", label: "Webex" },
            { value: "ask_invitee", label: "Invitee chooses" },
            { value: "custom", label: "Custom" },
          ],
          help: "Must be a location the event type offers. Leave unset for round robin event types.",
        },
        {
          kind: "text",
          name: "location",
          label: "Address or phone number",
          showWhen: { field: "locationKind", equals: locationKindsWithValue },
        },
        {
          kind: "pairs",
          name: "questions",
          label: "Answers",
          keyPlaceholder: "Question, exactly as written",
          valuePlaceholder: "Answer",
        },
        {
          kind: "text",
          name: "guests",
          label: "Guests",
          help: "Optional. Up to 10 emails, separated by commas.",
        },
        {
          kind: "text",
          name: "phone",
          label: "Text reminder number",
          placeholder: "+14155551234",
          help: "Optional.",
        },
      ],
      validate: (config) =>
        requireEventType(config) ??
        (isBlank(config.startTime) ? "Enter a start time." : null) ??
        (isBlank(config.name) ? "Enter the invitee's name." : null) ??
        (isBlank(config.email) ? "Enter the invitee's email." : null),
      run: async (context) => {
        const { config } = context;
        const eventTypeId = eventTypeIdOf(config.eventType);
        const startTime = timeOf(config.startTime, "Start time");
        if (!startTime) throw new Error("Enter a start time.");
        const invitee = {
          name: requiredText(config.name, "the invitee's name"),
          email: requiredText(config.email, "the invitee's email"),
          timezone: optionalText(config.timezone) ?? "UTC",
        };
        const phone = optionalText(config.phone);
        const guests = guestsOf(config.guests);
        const answers = answersOf(config.questions);
        const kind = config.locationKind;
        const location = locationKindsWithValue.includes(kind)
          ? requiredText(config.location, "the address or phone number")
          : null;
        const call = callOf(context);
        let questions: JsonValue[] = [];
        if (answers.length > 0) {
          const eventType = await resourceOf(call, {
            url: `${apiBase}/event_types/${eventTypeId}`,
            missing: "that event type",
          });
          const asked = eventTypeOf(eventType).questions;
          questions = answers.map(({ question, answer }) => {
            const found = asked.find((item) => item.name === question);
            if (!found) throw new Error(`The event type has no question "${question}".`);
            return { question, answer, position: found.position };
          });
        }
        const booked = await resourceOf(call, {
          method: "POST",
          url: `${apiBase}/invitees`,
          json: {
            event_type: `${apiBase}/event_types/${eventTypeId}`,
            start_time: startTime,
            invitee: { ...invitee, ...(phone ? { text_reminder_number: phone } : {}) },
            ...(kind === "default"
              ? {}
              : { location: { kind, ...(location ? { location } : {}) } }),
            ...(questions.length > 0 ? { questions_and_answers: questions } : {}),
            ...(guests.length > 0 ? { event_guests: guests } : {}),
          },
          missing: "that event type",
        });
        return { output: inviteeOf(booked) };
      },
    },
  },
});
