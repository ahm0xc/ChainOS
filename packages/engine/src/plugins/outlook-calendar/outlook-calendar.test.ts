import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf } from "../registry.ts";
import { sharedClientStateOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

type Route = (request: PluginHttpRequest) => Reply | undefined;

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `calendar-refresh-${counter}`,
    account: "me@example.com",
  };
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        const isToken = input.url.includes("login.microsoftonline.com");
        if (!isToken) requests.push(input);
        const reply: Reply = isToken
          ? { body: { access_token: "access-token", expires_in: 3600 } }
          : (route(input) ?? {});
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  route: Route,
  installed: InstallValues = installedValues(),
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function triggerOf() {
  const webhook = nodeOf("outlook-calendar.event")?.trigger?.webhook;
  if (!webhook) throw new Error("The trigger is not registered.");
  return webhook;
}

async function parse(
  request: { query?: Record<string, string>; body?: JsonValue },
  events = "any",
  installed: InstallValues = installedValues(),
  state: JsonValue = { subscriptionId: "sub_1", expiresAt: "", clientState: "state-1" },
) {
  return triggerOf().parse({
    request: {
      method: "POST",
      headers: {},
      query: request.query ?? {},
      body: request.body ?? null,
      text: "",
    },
    config: { events },
    installed,
    state,
  });
}

const graph = "https://graph.microsoft.com/v1.0";
const me = `${graph}/me`;
const hookUrl = "https://chainos.test/api/hooks/abc";
const day = 24 * 60 * 60 * 1000;

const graphEvent = {
  id: "evt_1",
  subject: "Project kickoff",
  bodyPreview: "Agenda",
  body: { contentType: "text", content: "Agenda\r\n" },
  location: { displayName: "Room 4B" },
  webLink: "https://outlook.office365.com/owa/?itemid=evt_1",
  onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/abc" },
  isAllDay: false,
  start: { dateTime: "2026-01-15T14:00:00.0000000", timeZone: "UTC" },
  end: { dateTime: "2026-01-15T15:00:00.0000000", timeZone: "UTC" },
  createdDateTime: "2026-01-12T16:20:11Z",
  lastModifiedDateTime: "2026-01-12T16:20:12Z",
  organizer: { emailAddress: { name: "John Smith", address: "john@example.com" } },
  attendees: [
    {
      type: "required",
      status: { response: "accepted" },
      emailAddress: { name: "Jane Doe", address: "jane@example.com" },
    },
  ],
  isOrganizer: true,
  isCancelled: false,
  responseStatus: { response: "organizer" },
  showAs: "busy",
  sensitivity: "normal",
  importance: "normal",
  categories: ["Clients"],
  type: "singleInstance",
  seriesMasterId: null,
  iCalUId: "ical-1",
  hasAttachments: false,
};

describe("outlook calendar plugin", () => {
  test("installs with Microsoft and asks for the calendar scope", () => {
    const install = installOf("outlook-calendar", "account");
    expect(install?.oauth?.defaultScopes).toEqual(["Calendars.ReadWrite"]);
    expect(install?.oauth?.requiredScopes).toEqual(["offline_access", "User.Read"]);
    expect(nodeOf("outlook-calendar.list_events")?.plugin.hosts).toContain("graph.microsoft.com");
  });

  test("list events reads a calendar view and shows times in the chosen zone", async () => {
    const { output, requests } = await runAction(
      "outlook-calendar.list_events",
      { from: "2026-01-15", until: "2026-01-16", timeZone: "America/New_York", maxResults: "5" },
      () => ({
        body: {
          value: [
            graphEvent,
            {
              ...graphEvent,
              id: "evt_2",
              isAllDay: true,
              start: { dateTime: "2026-01-15T00:00:00.0000000", timeZone: "UTC" },
              end: { dateTime: "2026-01-16T00:00:00.0000000", timeZone: "UTC" },
            },
          ],
        },
      }),
    );
    expect(requests[0]?.url).toBe(
      `${me}/calendarView?startDateTime=2026-01-15T05%3A00%3A00.000Z&endDateTime=2026-01-16T05%3A00%3A00.000Z&$orderby=start%2FdateTime&$top=5`,
    );
    expect(requests[0]?.headers?.Prefer).toBe('outlook.body-content-type="text"');
    const events = output.events as Record<string, JsonValue>[];
    expect(events[0]).toMatchObject({
      id: "evt_1",
      subject: "Project kickoff",
      description: "Agenda\r\n",
      location: "Room 4B",
      onlineMeetingUrl: "https://teams.microsoft.com/l/meetup-join/abc",
      allDay: false,
      start: "2026-01-15T09:00:00-05:00",
      end: "2026-01-15T10:00:00-05:00",
      organizer: { email: "john@example.com", name: "John Smith" },
      attendees: [
        { email: "jane@example.com", name: "Jane Doe", type: "required", response: "accepted" },
      ],
      response: "organizer",
      categories: ["Clients"],
    });
    expect(events[1]).toMatchObject({ allDay: true, start: "2026-01-15", end: "2026-01-16" });
    expect(output).toMatchObject({
      count: 2,
      hasMore: false,
      from: "2026-01-15T00:00:00-05:00",
      until: "2026-01-16T00:00:00-05:00",
    });
  });

  test("list events defaults to the next seven days in UTC", async () => {
    const before = Date.now();
    const { output, requests } = await runAction("outlook-calendar.list_events", {}, () => ({
      body: { value: [graphEvent] },
    }));
    const url = new URL(requests[0]!.url);
    const from = Date.parse(url.searchParams.get("startDateTime")!);
    const until = Date.parse(url.searchParams.get("endDateTime")!);
    expect(from).toBeGreaterThanOrEqual(before);
    expect(until - from).toBe(7 * day);
    expect((output.events as Record<string, JsonValue>[])[0]?.start).toBe("2026-01-15T14:00:00Z");
  });

  test("list events searches across pages and reports when more match", async () => {
    const page = `${me}/calendarView?$skip=100`;
    const { output, requests } = await runAction(
      "outlook-calendar.list_events",
      { from: "2026-01-15", until: "2026-02-15", query: "REVIEW", maxResults: "2" },
      (request): Reply =>
        request.url === page
          ? {
              body: {
                value: [
                  { ...graphEvent, id: "evt_3", subject: "Design review" },
                  { ...graphEvent, id: "evt_4", subject: "Code review" },
                ],
              },
            }
          : {
              body: {
                value: [graphEvent, { ...graphEvent, id: "evt_2", subject: "Budget review" }],
                "@odata.nextLink": page,
              },
            },
    );
    expect(requests).toHaveLength(2);
    expect(new URL(requests[0]!.url).searchParams.get("$top")).toBe("100");
    expect((output.events as Record<string, JsonValue>[]).map((event) => event.id)).toEqual([
      "evt_2",
      "evt_3",
    ]);
    expect(output.hasMore).toBe(true);
  });

  test("list events looks a calendar up by name", async () => {
    const { requests } = await runAction(
      "outlook-calendar.list_events",
      { calendar: "work", from: "2026-01-15", until: "2026-01-16" },
      (request): Reply =>
        request.url.startsWith(`${me}/calendars?`)
          ? {
              body: {
                value: [
                  { id: "cal_default", name: "Calendar", isDefaultCalendar: true },
                  { id: "cal/work=", name: "Work" },
                ],
              },
            }
          : { body: { value: [] } },
    );
    expect(requests[1]?.url.startsWith(`${me}/calendars/cal%2Fwork%3D/calendarView?`)).toBe(true);
    await expect(
      runAction(
        "outlook-calendar.list_events",
        { calendar: "Holidays", from: "2026-01-15", until: "2026-01-16" },
        () => ({ body: { value: [] } }),
      ),
    ).rejects.toThrow("no calendar called Holidays");
  });

  test("list events rejects a range that ends before it starts", async () => {
    await expect(
      runAction(
        "outlook-calendar.list_events",
        { from: "2026-01-16", until: "2026-01-15" },
        () => ({}),
      ),
    ).rejects.toThrow("Until must be after From");
  });

  test("get event encodes the id", async () => {
    const { output, requests } = await runAction(
      "outlook-calendar.get_event",
      { eventId: "AAMk/GI2+T=" },
      () => ({ body: graphEvent }),
    );
    expect(requests[0]?.url).toBe(`${me}/events/AAMk%2FGI2%2BT%3D`);
    expect(output.id).toBe("evt_1");
    await expect(
      runAction("outlook-calendar.get_event", { eventId: "not an id" }, () => ({})),
    ).rejects.toThrow("not an Outlook event ID");
  });

  test("create event sends UTC times, attendees and a Teams meeting", async () => {
    const created = await runAction(
      "outlook-calendar.create_event",
      {
        subject: "Project kickoff",
        start: "2026-01-15T09:00",
        end: "2026-01-15T10:00:00-05:00",
        timeZone: "America/New_York",
        description: "Agenda",
        location: "Room 4B",
        attendees: [{ email: "grace@example.com", optional: true }, "Jane Doe <jane@example.com>"],
        onlineMeeting: "yes",
        showAs: "tentative",
        isPrivate: "yes",
      },
      () => ({ status: 201, body: graphEvent }),
    );
    expect(created.requests[0]?.method).toBe("POST");
    expect(created.requests[0]?.url).toBe(`${me}/events`);
    expect(created.requests[0]?.json).toEqual({
      subject: "Project kickoff",
      start: { dateTime: "2026-01-15T14:00:00", timeZone: "UTC" },
      end: { dateTime: "2026-01-15T15:00:00", timeZone: "UTC" },
      body: { contentType: "text", content: "Agenda" },
      location: { displayName: "Room 4B" },
      attendees: [
        { emailAddress: { address: "grace@example.com" }, type: "optional" },
        { emailAddress: { address: "jane@example.com", name: "Jane Doe" }, type: "required" },
      ],
      isOnlineMeeting: true,
      onlineMeetingProvider: "teamsForBusiness",
      showAs: "tentative",
      sensitivity: "private",
    });
    expect(created.output.start).toBe("2026-01-15T09:00:00-05:00");
  });

  test("create event makes a one-day all-day event in the chosen zone", async () => {
    const { requests } = await runAction(
      "outlook-calendar.create_event",
      { subject: "Holiday", allDay: "yes", start: "2026-01-19", timeZone: "Asia/Dhaka" },
      () => ({ status: 201, body: {} }),
    );
    expect(requests[0]?.json).toEqual({
      subject: "Holiday",
      start: { dateTime: "2026-01-19T00:00:00", timeZone: "Asia/Dhaka" },
      end: { dateTime: "2026-01-20T00:00:00", timeZone: "Asia/Dhaka" },
      isAllDay: true,
    });
  });

  test("create event validates its fields", async () => {
    const definition = nodeOf("outlook-calendar.create_event")!;
    expect(definition.validate({ subject: "", start: "x" })).toBe("Enter an event title.");
    expect(definition.validate({ subject: "A", start: "x", end: "", allDay: "no" })).toBe(
      "Enter an end time.",
    );
    await expect(
      runAction(
        "outlook-calendar.create_event",
        { subject: "A", start: "2026-01-15T10:00:00Z", end: "2026-01-15T09:00:00Z" },
        () => ({}),
      ),
    ).rejects.toThrow("End must be after Start");
    await expect(
      runAction(
        "outlook-calendar.create_event",
        { subject: "A", start: "2026-01-15T10:00", end: "2026-01-15T11:00" },
        () => ({}),
      ),
    ).rejects.toThrow("needs a time zone offset");
  });

  test("update event patches only what changed and adds attendees", async () => {
    const { requests } = await runAction(
      "outlook-calendar.update_event",
      {
        eventId: "evt_1",
        subject: "Moved",
        start: "2026-01-16T09:00:00Z",
        attendeesMode: "add",
        attendees: "jane@example.com, grace@example.com",
      },
      (request): Reply =>
        request.method === "PATCH"
          ? { body: graphEvent }
          : { body: { attendees: graphEvent.attendees } },
    );
    expect(requests[0]?.url).toBe(`${me}/events/evt_1?$select=attendees`);
    expect(requests[1]?.method).toBe("PATCH");
    expect(requests[1]?.json).toEqual({
      subject: "Moved",
      start: { dateTime: "2026-01-16T09:00:00", timeZone: "UTC" },
      attendees: [
        ...graphEvent.attendees,
        { emailAddress: { address: "grace@example.com" }, type: "required" },
      ],
    });
  });

  test("update event turns an event into an all-day one and clears attendees", async () => {
    const { requests } = await runAction(
      "outlook-calendar.update_event",
      { eventId: "evt_1", start: "2026-01-19", end: "2026-01-21", attendeesMode: "clear" },
      () => ({ body: graphEvent }),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.json).toEqual({
      start: { dateTime: "2026-01-19T00:00:00", timeZone: "UTC" },
      end: { dateTime: "2026-01-21T00:00:00", timeZone: "UTC" },
      isAllDay: true,
      attendees: [],
    });
    await expect(
      runAction("outlook-calendar.update_event", { eventId: "evt_1", start: "2026-01-19" }, () => ({
        body: graphEvent,
      })),
    ).rejects.toThrow("needs both Start and End");
    const untouched = { eventId: "evt_1", attendeesMode: "keep", showAs: "keep" };
    expect(nodeOf("outlook-calendar.update_event")!.validate(untouched)).toBe(
      "Choose at least one field to update.",
    );
  });

  test("delete event removes it, or cancels the meeting with a message", async () => {
    const removed = await runAction("outlook-calendar.delete_event", { eventId: "evt_1" }, () => ({
      status: 204,
    }));
    expect(removed.requests[0]?.method).toBe("DELETE");
    expect(removed.requests[0]?.url).toBe(`${me}/events/evt_1`);
    expect(removed.output).toEqual({ deleted: true, eventId: "evt_1", notified: false });

    const cancelled = await runAction(
      "outlook-calendar.delete_event",
      { eventId: "evt_1", message: "Something came up." },
      () => ({ status: 202 }),
    );
    expect(cancelled.requests[0]?.method).toBe("POST");
    expect(cancelled.requests[0]?.url).toBe(`${me}/events/evt_1/cancel`);
    expect(cancelled.requests[0]?.json).toEqual({ comment: "Something came up." });
    expect(cancelled.output.notified).toBe(true);
  });

  test("respond to event calls the matching Graph action", async () => {
    const { output, requests } = await runAction(
      "outlook-calendar.respond_to_event",
      { eventId: "evt_1", response: "tentative", comment: "Might be late", notify: "no" },
      () => ({ status: 202 }),
    );
    expect(requests[0]?.url).toBe(`${me}/events/evt_1/tentativelyAccept`);
    expect(requests[0]?.json).toEqual({ sendResponse: false, comment: "Might be late" });
    expect(output).toEqual({ eventId: "evt_1", response: "tentative", organizerNotified: false });
  });

  test("check availability reads the account's own calendar without people", async () => {
    const { output, requests } = await runAction(
      "outlook-calendar.check_availability",
      { from: "2026-01-15T09:00:00Z", until: "2026-01-15T17:00:00Z" },
      () => ({
        body: {
          value: [
            graphEvent,
            { ...graphEvent, showAs: "free" },
            { ...graphEvent, isCancelled: true },
          ],
        },
      }),
    );
    expect(requests[0]?.url.startsWith(`${me}/calendarView?`)).toBe(true);
    expect(output).toEqual({
      from: "2026-01-15T09:00:00Z",
      until: "2026-01-15T17:00:00Z",
      available: false,
      busyCount: 1,
      schedules: [
        {
          person: "me@example.com",
          busy: [{ start: "2026-01-15T14:00:00Z", end: "2026-01-15T15:00:00Z", status: "busy" }],
          error: null,
        },
      ],
    });
  });

  test("says when a range holds more events than can be read", async () => {
    const page = `${me}/calendarView?$skip=100`;
    const route: Route = () => ({ body: { value: [], "@odata.nextLink": page } });
    const listed = await runAction(
      "outlook-calendar.list_events",
      { from: "2026-01-15", until: "2026-02-15", query: "review" },
      route,
    );
    expect(listed.requests).toHaveLength(10);
    expect(listed.output).toMatchObject({ count: 0, hasMore: true });

    const checked = await runAction(
      "outlook-calendar.check_availability",
      { from: "2026-01-15T09:00:00Z", until: "2026-01-15T17:00:00Z" },
      route,
    );
    expect(checked.output).toMatchObject({ available: false, busyCount: 0 });
    expect((checked.output.schedules as { error: string }[])[0]!.error).toContain("shorter range");
  });

  test("check availability asks Graph for other people's schedules", async () => {
    const { output, requests } = await runAction(
      "outlook-calendar.check_availability",
      {
        people: "Ada@example.com, grace@example.com, room@example.com",
        from: "2026-01-15T09:00",
        until: "2026-01-15T17:00",
        timeZone: "Europe/London",
      },
      (): Reply => ({
        body: {
          value: [
            {
              scheduleId: "ada@example.com",
              scheduleItems: [
                {
                  status: "oof",
                  start: { dateTime: "2026-01-15T10:00:00.0000000", timeZone: "UTC" },
                  end: { dateTime: "2026-01-15T11:00:00.0000000", timeZone: "UTC" },
                },
                {
                  status: "free",
                  start: { dateTime: "2026-01-15T12:00:00.0000000", timeZone: "UTC" },
                  end: { dateTime: "2026-01-15T13:00:00.0000000", timeZone: "UTC" },
                },
              ],
            },
            { scheduleId: "grace@example.com", error: { message: "Mailbox not found." } },
          ],
        },
      }),
    );
    expect(requests[0]?.url).toBe(`${me}/calendar/getSchedule`);
    expect(requests[0]?.json).toEqual({
      schedules: ["Ada@example.com", "grace@example.com", "room@example.com"],
      startTime: { dateTime: "2026-01-15T09:00:00", timeZone: "UTC" },
      endTime: { dateTime: "2026-01-15T17:00:00", timeZone: "UTC" },
      availabilityViewInterval: 30,
    });
    expect(output.available).toBe(false);
    expect(output.schedules).toEqual([
      {
        person: "Ada@example.com",
        busy: [
          { start: "2026-01-15T10:00:00+00:00", end: "2026-01-15T11:00:00+00:00", status: "oof" },
        ],
        error: null,
      },
      { person: "grace@example.com", busy: [], error: "Mailbox not found." },
      {
        person: "room@example.com",
        busy: [],
        error: "Outlook did not return this person's schedule.",
      },
    ]);
  });

  test("list calendars shapes each calendar", async () => {
    const { output, requests } = await runAction("outlook-calendar.list_calendars", {}, () => ({
      body: {
        value: [
          {
            id: "cal_1",
            name: "Calendar",
            isDefaultCalendar: true,
            canEdit: true,
            hexColor: "#0078d4",
            owner: { address: "me@example.com" },
          },
        ],
      },
    }));
    expect(requests[0]?.url).toBe(`${me}/calendars?$top=100`);
    expect(output).toEqual({
      calendars: [
        {
          id: "cal_1",
          name: "Calendar",
          isDefault: true,
          canEdit: true,
          color: "#0078d4",
          owner: "me@example.com",
        },
      ],
      count: 1,
    });
  });

  test("explains a missing event and a missing scope", async () => {
    await expect(
      runAction("outlook-calendar.get_event", { eventId: "gone" }, () => ({
        status: 404,
        body: { error: { code: "ErrorItemNotFound", message: "Not found." } },
      })),
    ).rejects.toThrow("Outlook could not find that event or calendar.");
    await expect(
      runAction("outlook-calendar.delete_event", { eventId: "evt_1" }, () => ({
        status: 403,
        body: { error: { code: "ErrorAccessDenied", message: "Access is denied." } },
      })),
    ).rejects.toThrow("include the Calendars.ReadWrite scope");
  });
});

describe("outlook calendar trigger", () => {
  test("answers Microsoft's validation request with the token as plain text", async () => {
    const result = await parse({ query: { validationToken: "token <1>" } });
    expect(result).toEqual({
      response: {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
        body: "token <1>",
      },
    });
  });

  test("turns notifications into one payload and drops repeats", async () => {
    const installed = installedValues();
    const clientState = "state-1";
    const result = await parse(
      {
        body: {
          value: [
            {
              subscriptionId: "sub_1",
              changeType: "created",
              clientState,
              resource: "Users/u1/Events/evt_1",
              resourceData: { id: "evt_1" },
            },
            {
              subscriptionId: "sub_1",
              changeType: "created",
              clientState,
              resource: "Users/u1/Events/evt_1",
              resourceData: { id: "evt_1" },
            },
            {
              subscriptionId: "sub_1",
              changeType: "deleted",
              clientState,
              resource: "Users/u1/Events/evt%2F2",
            },
            {
              subscriptionId: "sub_1",
              changeType: "updated",
              clientState: "forged",
              resourceData: { id: "evt_9" },
            },
            {
              subscriptionId: "sub_other",
              changeType: "updated",
              clientState,
              resourceData: { id: "evt_8" },
            },
          ],
        },
      },
      "any",
      installed,
    );
    expect(result).toEqual({
      payload: {
        changeType: "created",
        eventId: "evt_1",
        changes: [
          { changeType: "created", eventId: "evt_1" },
          { changeType: "deleted", eventId: "evt/2" },
        ],
        count: 2,
      },
    });
  });

  test("skips unwanted changes and refuses a wrong client state", async () => {
    const installed = installedValues();
    const body = {
      value: [
        {
          subscriptionId: "sub_1",
          changeType: "updated",
          clientState: "state-1",
          resourceData: { id: "evt_1" },
        },
      ],
    };
    expect(await parse({ body }, "created", installed)).toEqual({
      response: { status: 202, headers: {}, body: { skipped: true } },
    });
    expect(await parse({ body }, "created_updated", installed)).toHaveProperty("payload");
    const forged = await parse(
      { body: { value: [{ subscriptionId: "sub_1", changeType: "updated", clientState: "no" }] } },
      "any",
      installed,
    );
    expect(forged).toMatchObject({ response: { status: 401 } });
    await expect(parse({ body: { hello: "world" } })).rejects.toThrow(
      "not a Microsoft Graph change notification",
    );
  });

  test("a notification only starts the hook whose subscription it belongs to", async () => {
    const installed = installedValues();
    const clientState = await sharedClientStateOf(installed);
    const body = {
      value: [{ subscriptionId: "sub_1", changeType: "created", clientState, resource: "x" }],
    };
    const shared = { subscriptionId: "sub_1", expiresAt: "" };
    expect(await parse({ body }, "any", installed, shared)).toHaveProperty("payload");
    for (const state of [
      { ...shared, subscriptionId: "sub_2" },
      { ...shared, clientState: "its-own" },
      null,
    ]) {
      expect(await parse({ body }, "any", installed, state)).toMatchObject({
        response: { status: 401 },
      });
    }
  });

  test("a badly encoded resource is refused like any other forgery", async () => {
    const body = { value: [{ changeType: "created", resource: "Users/u1/Events/%E0%A4%A" }] };
    expect(await parse({ body })).toMatchObject({ response: { status: 401 } });
  });

  test("renew replaces a subscription that still has the shared client state", async () => {
    const { http, requests } = fakeHttp((request): Reply =>
      request.method === "POST"
        ? { status: 201, body: { id: "sub_2", expirationDateTime: "2026-02-01T00:00:00Z" } }
        : { status: 204 },
    );
    const renewed = await triggerOf().renew?.({
      config: { events: "any" },
      installed: installedValues(),
      http,
      webhookUrl: hookUrl,
      state: { subscriptionId: "sub_1", expiresAt: new Date(Date.now() + day).toISOString() },
    } as never);
    expect(renewed).toMatchObject({ subscriptionId: "sub_2" });
    expect(renewed).toHaveProperty("clientState");
    expect(requests.map((request) => [request.method, request.url])).toEqual([
      ["POST", `${graph}/subscriptions`],
      ["DELETE", `${graph}/subscriptions/sub_1`],
    ]);
  });

  test("turning the workflow on subscribes and turning it off unsubscribes", async () => {
    const installed = installedValues();
    const { http, requests } = fakeHttp((request): Reply =>
      request.method === "POST"
        ? { status: 201, body: { id: "sub_1", expirationDateTime: "2026-01-21T00:00:00Z" } }
        : { status: 204 },
    );
    const context = { config: { events: "created_updated" }, installed, http, webhookUrl: hookUrl };
    const before = Date.now();
    const state = await triggerOf().enable?.(context as never);
    const sent = requests[0]?.json as Record<string, string>;
    expect(sent.clientState).toMatch(/^[0-9a-f]{64}$/);
    expect(state).toEqual({
      subscriptionId: "sub_1",
      expiresAt: "2026-01-21T00:00:00Z",
      clientState: sent.clientState!,
    });
    await triggerOf().enable?.(context as never);
    expect((requests.pop()!.json as Record<string, string>).clientState).not.toBe(sent.clientState);
    expect(requests[0]?.url).toBe(`${graph}/subscriptions`);
    expect(sent).toMatchObject({
      changeType: "created,updated",
      notificationUrl: hookUrl,
      resource: "me/events",
    });
    const lifetime = Date.parse(sent.expirationDateTime!) - before;
    expect(lifetime).toBeGreaterThan(5 * day);
    expect(lifetime).toBeLessThan(7 * day);

    await triggerOf().disable?.({ ...context, state: state ?? null } as never);
    expect(requests[1]?.method).toBe("DELETE");
    expect(requests[1]?.url).toBe(`${graph}/subscriptions/sub_1`);
  });

  test("refuses to subscribe from an address Microsoft cannot reach", async () => {
    const { http, requests } = fakeHttp(() => ({}));
    const context = { config: { events: "any" }, installed: installedValues(), http };
    await expect(
      triggerOf().enable?.({
        ...context,
        webhookUrl: "http://localhost:3000/api/hooks/abc",
      } as never),
    ).rejects.toThrow("needs a public HTTPS address");
    expect(requests).toHaveLength(0);

    const failing = fakeHttp(() => ({
      status: 400,
      body: {
        error: { code: "ValidationError", message: "Subscription validation request failed." },
      },
    }));
    await expect(
      triggerOf().enable?.({ ...context, http: failing.http, webhookUrl: hookUrl } as never),
    ).rejects.toThrow("needs a public HTTPS address");
  });

  test("renew leaves a fresh subscription alone and extends one that is running out", async () => {
    const { http, requests } = fakeHttp(() => ({
      body: { id: "sub_1", expirationDateTime: "2026-02-01T00:00:00Z" },
    }));
    const context = {
      config: { events: "any" },
      installed: installedValues(),
      http,
      webhookUrl: hookUrl,
    };
    const fresh = {
      subscriptionId: "sub_1",
      expiresAt: new Date(Date.now() + 5 * day).toISOString(),
    };
    expect(await triggerOf().renew?.({ ...context, state: fresh } as never)).toBeUndefined();
    expect(requests).toHaveLength(0);

    const ending = {
      subscriptionId: "sub_1",
      expiresAt: new Date(Date.now() + day).toISOString(),
      clientState: "state-1",
    };
    expect(await triggerOf().renew?.({ ...context, state: ending } as never)).toEqual({
      subscriptionId: "sub_1",
      expiresAt: "2026-02-01T00:00:00Z",
      clientState: "state-1",
    });
    expect(requests[0]?.method).toBe("PATCH");
    expect(requests[0]?.url).toBe(`${graph}/subscriptions/sub_1`);
  });

  test("renew subscribes again when Microsoft has dropped the subscription", async () => {
    const { http, requests } = fakeHttp((request): Reply =>
      request.method === "PATCH"
        ? { status: 404, body: { error: { code: "ResourceNotFound", message: "Gone." } } }
        : { status: 201, body: { id: "sub_2", expirationDateTime: "2026-02-01T00:00:00Z" } },
    );
    const state = {
      subscriptionId: "sub_1",
      expiresAt: new Date(Date.now() - day).toISOString(),
      clientState: "state-1",
    };
    const renewed = await triggerOf().renew?.({
      config: { events: "any" },
      installed: installedValues(),
      http,
      webhookUrl: hookUrl,
      state,
    } as never);
    expect(renewed).toMatchObject({ subscriptionId: "sub_2", expiresAt: "2026-02-01T00:00:00Z" });
    expect(renewed).not.toMatchObject({ clientState: "state-1" });
    expect(requests.map((request) => request.method)).toEqual(["PATCH", "POST"]);
  });
});
