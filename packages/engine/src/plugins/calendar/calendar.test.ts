import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf } from "../registry.ts";

type Reply = Partial<HttpResponseOutput>;

type Route = (request: PluginHttpRequest) => Reply | undefined;

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `calendar-refresh-${counter}`,
    account: "ada@example.com",
  };
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply: Reply =
          input.url === "https://oauth2.googleapis.com/token"
            ? { body: { access_token: "access-token", expires_in: 3600 } }
            : (route(input) ?? {});
        return { status: reply.status ?? 200, headers: {}, body: reply.body ?? {} };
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
  return {
    output: result.output,
    requests: requests.filter((item) => !item.url.includes("oauth2")),
  };
}

describe("calendar plugin", () => {
  test("list calendars queries calendarList and shapes entries", async () => {
    const { output, requests } = await runAction(
      "calendar.list_calendars",
      { minAccessRole: "writer", showHidden: "yes", maxResults: "20" },
      () => ({
        body: {
          items: [
            {
              id: "ada@example.com",
              summary: "Ada",
              timeZone: "America/New_York",
              primary: true,
              accessRole: "owner",
              selected: true,
            },
          ],
          nextPageToken: "page-2",
        },
      }),
    );
    expect(requests).toHaveLength(1);
    const listUrl = new URL(requests[0]!.url);
    expect(`${listUrl.origin}${listUrl.pathname}`).toBe(
      "https://www.googleapis.com/calendar/v3/users/me/calendarList",
    );
    expect(Object.fromEntries(listUrl.searchParams)).toEqual({
      maxResults: "20",
      showHidden: "true",
      minAccessRole: "writer",
    });
    expect(output).toEqual({
      calendars: [
        {
          id: "ada@example.com",
          summary: "Ada",
          description: null,
          location: null,
          timeZone: "America/New_York",
          primary: true,
          accessRole: "owner",
          backgroundColor: null,
          foregroundColor: null,
          selected: true,
          hidden: false,
        },
      ],
      count: 1,
      hasMore: true,
    });
  });

  test("create calendar posts summary and optional fields", async () => {
    const { output, requests } = await runAction(
      "calendar.create_calendar",
      { summary: "Releases", timeZone: "Europe/London", location: "London" },
      () => ({
        body: {
          id: "team@group.calendar.google.com",
          summary: "Releases",
          timeZone: "Europe/London",
          location: "London",
        },
      }),
    );
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url).toBe("https://www.googleapis.com/calendar/v3/calendars");
    expect(requests[0]?.json).toEqual({
      summary: "Releases",
      timeZone: "Europe/London",
      location: "London",
    });
    expect(output).toEqual({
      id: "team@group.calendar.google.com",
      summary: "Releases",
      description: null,
      location: "London",
      timeZone: "Europe/London",
    });
  });

  test("list events converts date bounds in timeZone and shapes events", async () => {
    const { output, requests } = await runAction(
      "calendar.list_events",
      {
        calendarId: "team@group.calendar.google.com",
        query: "sync",
        timeMin: "2026-01-15",
        timeMax: "2026-01-16",
        timeZone: "America/New_York",
        maxResults: "10",
      },
      () => ({
        body: {
          summary: "Team",
          timeZone: "America/New_York",
          items: [
            {
              id: "evt_1",
              status: "confirmed",
              summary: "Design sync",
              start: { dateTime: "2026-01-15T10:00:00-05:00", timeZone: "America/New_York" },
              end: { dateTime: "2026-01-15T11:00:00-05:00", timeZone: "America/New_York" },
              conferenceData: {
                entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/abc-defg" }],
              },
              attendees: [{ email: "ada@example.com", responseStatus: "accepted", self: true }],
            },
          ],
        },
      }),
    );
    const eventsUrl = new URL(requests[0]!.url);
    expect(`${eventsUrl.origin}${eventsUrl.pathname}`).toBe(
      "https://www.googleapis.com/calendar/v3/calendars/team%40group.calendar.google.com/events",
    );
    expect(Object.fromEntries(eventsUrl.searchParams)).toEqual({
      maxResults: "10",
      singleEvents: "true",
      orderBy: "startTime",
      q: "sync",
      timeMin: "2026-01-15T05:00:00.000Z",
      timeMax: "2026-01-16T05:00:00.000Z",
      timeZone: "America/New_York",
    });
    expect(output).toMatchObject({
      count: 1,
      hasMore: false,
      summary: "Team",
      timeZone: "America/New_York",
      events: [
        {
          id: "evt_1",
          summary: "Design sync",
          allDay: false,
          start: "2026-01-15T10:00:00-05:00",
          end: "2026-01-15T11:00:00-05:00",
          meetLink: "https://meet.google.com/abc-defg",
        },
      ],
    });
  });

  test("list events rejects startTime sort when recurring events are not expanded", async () => {
    const definition = nodeOf("calendar.list_events")!;
    expect(definition.validate({ expandRecurring: "no", orderBy: "startTime" })).toContain(
      "expanding recurring events",
    );
    await expect(
      runAction(
        "calendar.list_events",
        { expandRecurring: "no", orderBy: "startTime" },
        () => ({}),
      ),
    ).rejects.toThrow("expanding recurring events");
  });

  test("get event encodes calendar and event ids", async () => {
    const { output, requests } = await runAction(
      "calendar.get_event",
      { calendarId: "a+b@group.calendar.google.com", eventId: "evt_20260115T090000Z" },
      () => ({
        body: {
          id: "evt_20260115T090000Z",
          summary: "Holiday",
          start: { date: "2026-01-15" },
          end: { date: "2026-01-16" },
        },
      }),
    );
    expect(requests[0]?.url).toBe(
      "https://www.googleapis.com/calendar/v3/calendars/a%2Bb%40group.calendar.google.com/events/evt_20260115T090000Z",
    );
    expect(output).toMatchObject({
      id: "evt_20260115T090000Z",
      allDay: true,
      start: "2026-01-15",
      end: "2026-01-16",
    });
  });

  test("create event sends timed event with attendees, meet link and recurrence", async () => {
    const { output, requests } = await runAction(
      "calendar.create_event",
      {
        summary: "Weekly sync",
        start: "2026-01-15 09:00",
        end: "2026-01-15 10:00",
        timeZone: "America/New_York",
        attendees: '"Lovelace, Ada" <ada@example.com>, grace@example.com',
        addMeet: "yes",
        sendUpdates: "all",
        visibility: "private",
        recurrence: "rrule:FREQ=WEEKLY;COUNT=4",
      },
      (request) => ({
        body: {
          id: "created_1",
          ...(request.json as Record<string, JsonValue>),
          hangoutLink: "https://meet.google.com/xyz",
        },
      }),
    );
    expect(requests[0]?.method).toBe("POST");
    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({
      sendUpdates: "all",
      conferenceDataVersion: "1",
    });
    expect(requests[0]?.json).toMatchObject({
      summary: "Weekly sync",
      start: { dateTime: "2026-01-15T09:00:00", timeZone: "America/New_York" },
      end: { dateTime: "2026-01-15T10:00:00", timeZone: "America/New_York" },
      status: "confirmed",
      visibility: "private",
      attendees: [
        { email: "ada@example.com", displayName: "Lovelace, Ada" },
        { email: "grace@example.com" },
      ],
      recurrence: ["RRULE:FREQ=WEEKLY;COUNT=4"],
      conferenceData: {
        createRequest: {
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },
    });
    expect(output).toMatchObject({ id: "created_1", meetLink: "https://meet.google.com/xyz" });
  });

  test("create event defaults single-day all-day end date to the next day", async () => {
    const { requests } = await runAction(
      "calendar.create_event",
      { summary: "Offsite", allDay: "yes", start: "2026-02-28" },
      () => ({
        body: { id: "allday_1", start: { date: "2026-02-28" }, end: { date: "2026-03-01" } },
      }),
    );
    expect(requests[0]?.json).toMatchObject({
      start: { date: "2026-02-28" },
      end: { date: "2026-03-01" },
    });
  });

  test("create event rejects missing timezone on local time and reversed bounds", async () => {
    await expect(
      runAction(
        "calendar.create_event",
        { summary: "Test", start: "2026-01-15T09:00", end: "2026-01-15T10:00" },
        () => ({}),
      ),
    ).rejects.toThrow("needs a time zone offset");
    await expect(
      runAction(
        "calendar.create_event",
        { summary: "Test", start: "2026-01-15T10:00:00Z", end: "2026-01-15T09:00:00Z" },
        () => ({}),
      ),
    ).rejects.toThrow("End time must be after Start time");
    await expect(
      runAction(
        "calendar.create_event",
        { summary: "Test", allDay: "yes", start: "2026-02-30" },
        () => ({}),
      ),
    ).rejects.toThrow("not a valid calendar date");
  });

  test("quick add event posts query parameters", async () => {
    const { requests } = await runAction(
      "calendar.quick_add_event",
      { text: "Coffee tomorrow 3pm", sendUpdates: "externalOnly" },
      () => ({ body: { id: "qa_1", summary: "Coffee" } }),
    );
    expect(requests[0]?.method).toBe("POST");
    const quickUrl = new URL(requests[0]!.url);
    expect(`${quickUrl.origin}${quickUrl.pathname}`).toBe(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events/quickAdd",
    );
    expect(Object.fromEntries(quickUrl.searchParams)).toEqual({
      text: "Coffee tomorrow 3pm",
      sendUpdates: "externalOnly",
    });
  });

  test("update event merges attendees when adding and clears conflicting date/dateTime fields", async () => {
    const { requests } = await runAction(
      "calendar.update_event",
      {
        eventId: "evt_1",
        allDay: "yes",
        start: "2026-03-10",
        end: "2026-03-12",
        attendeesMode: "add",
        attendees: "ada@example.com, linus@example.com",
        addMeet: "no",
      },
      (request): Reply | undefined => {
        if (request.method === "GET") {
          return {
            body: {
              id: "evt_1",
              attendees: [{ email: "ADA@example.com", responseStatus: "accepted" }],
            },
          };
        }
        return { body: { id: "evt_1", ...(request.json as Record<string, JsonValue>) } };
      },
    );
    expect(requests).toHaveLength(2);
    expect(requests[1]?.method).toBe("PATCH");
    expect(Object.fromEntries(new URL(requests[1]!.url).searchParams)).toEqual({
      sendUpdates: "none",
      conferenceDataVersion: "1",
    });
    expect(requests[1]?.json).toEqual({
      start: { date: "2026-03-10", dateTime: null, timeZone: null },
      end: { date: "2026-03-12", dateTime: null, timeZone: null },
      attendees: [
        { email: "ADA@example.com", responseStatus: "accepted" },
        { email: "linus@example.com" },
      ],
      conferenceData: null,
    });
  });

  test("delete event sends DELETE and returns confirmation", async () => {
    const { output, requests } = await runAction(
      "calendar.delete_event",
      { eventId: "evt_1", sendUpdates: "all" },
      () => ({ status: 204, body: null }),
    );
    expect(requests[0]?.method).toBe("DELETE");
    expect(Object.fromEntries(new URL(requests[0]!.url).searchParams)).toEqual({
      sendUpdates: "all",
    });
    expect(output).toEqual({ deleted: true, calendarId: "primary", eventId: "evt_1" });
  });

  test("respond to event updates the self attendee status and fails if not invited", async () => {
    const { requests } = await runAction(
      "calendar.respond_to_event",
      { eventId: "evt_1", response: "accepted", comment: "See you there" },
      (request): Reply | undefined => {
        if (request.method === "GET") {
          return {
            body: {
              id: "evt_1",
              attendees: [
                { email: "boss@example.com", organizer: true, responseStatus: "accepted" },
                { email: "ada@example.com", self: true, responseStatus: "needsAction" },
              ],
            },
          };
        }
        return { body: { id: "evt_1", ...(request.json as Record<string, JsonValue>) } };
      },
    );
    expect(requests[1]?.method).toBe("PATCH");
    expect(requests[1]?.json).toEqual({
      attendees: [
        { email: "boss@example.com", organizer: true, responseStatus: "accepted" },
        {
          email: "ada@example.com",
          self: true,
          responseStatus: "accepted",
          comment: "See you there",
        },
      ],
    });

    await expect(
      runAction("calendar.respond_to_event", { eventId: "evt_1", response: "declined" }, () => ({
        body: { id: "evt_1", attendees: [{ email: "other@example.com" }] },
      })),
    ).rejects.toThrow("not listed as an attendee");
  });

  test("check availability queries freeBusy and treats errors as unavailable", async () => {
    const { output, requests } = await runAction(
      "calendar.check_availability",
      {
        calendars: "primary, room@resource.calendar.google.com",
        timeMin: "2026-07-01T09:00",
        timeMax: "2026-07-01T17:00",
        timeZone: "America/New_York",
      },
      () => ({
        body: {
          timeMin: "2026-07-01T13:00:00Z",
          timeMax: "2026-07-01T21:00:00Z",
          calendars: {
            primary: { busy: [] },
            "room@resource.calendar.google.com": {
              busy: [{ start: "2026-07-01T14:00:00Z", end: "2026-07-01T15:00:00Z" }],
            },
          },
        },
      }),
    );
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url).toBe("https://www.googleapis.com/calendar/v3/freeBusy");
    expect(requests[0]?.json).toEqual({
      timeMin: "2026-07-01T13:00:00.000Z",
      timeMax: "2026-07-01T21:00:00.000Z",
      timeZone: "America/New_York",
      items: [{ id: "primary" }, { id: "room@resource.calendar.google.com" }],
    });
    expect(output).toEqual({
      timeMin: "2026-07-01T13:00:00Z",
      timeMax: "2026-07-01T21:00:00Z",
      available: false,
      busyCount: 1,
      calendars: [
        { calendarId: "primary", busy: [], errors: [] },
        {
          calendarId: "room@resource.calendar.google.com",
          busy: [{ start: "2026-07-01T14:00:00Z", end: "2026-07-01T15:00:00Z" }],
          errors: [],
        },
      ],
    });

    const errored = await runAction(
      "calendar.check_availability",
      {
        calendars: "missing@example.com",
        timeMin: "2026-07-01T09:00:00Z",
        timeMax: "2026-07-01T10:00:00Z",
      },
      () => ({
        body: {
          calendars: {
            "missing@example.com": {
              busy: [],
              errors: [{ domain: "global", reason: "notFound" }],
            },
          },
        },
      }),
    );
    expect(errored.output).toMatchObject({ available: false, busyCount: 0 });

    const missing = await runAction(
      "calendar.check_availability",
      {
        calendars: "primary, Primary",
        timeMin: "2026-07-01T09:00:00Z",
        timeMax: "2026-07-01T10:00:00Z",
      },
      () => ({ body: { calendars: {} } }),
    );
    expect(missing.output).toEqual({
      timeMin: "2026-07-01T09:00:00Z",
      timeMax: "2026-07-01T10:00:00Z",
      available: false,
      busyCount: 0,
      calendars: [
        {
          calendarId: "primary",
          busy: [],
          errors: [{ domain: null, reason: "notReturned" }],
        },
      ],
    });

    const caseFolded = await runAction(
      "calendar.check_availability",
      {
        calendars: "Ada@Example.com",
        timeMin: "2026-07-01T09:00:00Z",
        timeMax: "2026-07-01T10:00:00Z",
      },
      () => ({ body: { calendars: { "ada@example.com": { busy: [] } } } }),
    );
    expect(caseFolded.output).toMatchObject({ available: true, busyCount: 0 });
  });

  test("supports recurrence parameters, json attendee strings, replace RSVP preservation and edge validations", async () => {
    const { requests: recurringRequests } = await runAction(
      "calendar.create_event",
      {
        summary: "Standup",
        start: "2026-01-15T09:00:00Z",
        end: "2026-01-15T09:15:00Z",
        timeZone: "America/New_York",
        attendees: '["ada@example.com","ADA@example.com","grace@example.com"]',
        recurrence:
          "EXDATE;VALUE=DATE:20260122\nRDATE;TZID=America/New_York:20260123T090000\nEXRULE:FREQ=DAILY",
      },
      () => ({ body: { id: "rec_1" } }),
    );
    expect(recurringRequests[0]?.json).toMatchObject({
      attendees: [{ email: "ada@example.com" }, { email: "grace@example.com" }],
      recurrence: [
        "EXDATE;VALUE=DATE:20260122",
        "RDATE;TZID=America/New_York:20260123T090000",
        "EXRULE:FREQ=DAILY",
      ],
    });

    await expect(
      runAction(
        "calendar.create_event",
        {
          summary: "Standup",
          start: "2026-01-15T09:00:00Z",
          end: "2026-01-15T09:15:00Z",
          recurrence: "RRULE:FREQ=DAILY;COUNT=3",
        },
        () => ({}),
      ),
    ).rejects.toThrow("Set Time zone for a repeating timed event");

    const { requests: replaceRequests } = await runAction(
      "calendar.update_event",
      {
        eventId: "evt_1",
        attendeesMode: "replace",
        attendees: "ada@example.com, linus@example.com",
      },
      (request): Reply | undefined =>
        request.method === "GET"
          ? {
              body: {
                id: "evt_1",
                attendees: [
                  { email: "ada@example.com", responseStatus: "accepted", self: true },
                  { email: "removed@example.com", responseStatus: "declined" },
                ],
              },
            }
          : { body: { id: "evt_1" } },
    );
    expect(replaceRequests[1]?.json).toEqual({
      attendees: [
        { email: "ada@example.com", responseStatus: "accepted", self: true },
        { email: "linus@example.com" },
      ],
    });

    await expect(
      runAction(
        "calendar.update_event",
        { eventId: "evt_1", allDay: "yes", start: "2026-03-10" },
        () => ({}),
      ),
    ).rejects.toThrow("Enter both Start and End");

    await expect(
      runAction("calendar.list_events", { maxResults: "1e2" }, () => ({}), installedValues()),
    ).rejects.toThrow("Max results must be a whole number");

    const { requests: pagedRequests } = await runAction(
      "calendar.list_events",
      { pageToken: "tok_2" },
      () => ({ body: { items: [] } }),
    );
    expect(new URL(pagedRequests[0]!.url).searchParams.get("pageToken")).toBe("tok_2");
  });

  test("explains Google Calendar errors and checks connected account", async () => {
    await expect(
      runAction("calendar.list_calendars", {}, () => ({
        status: 403,
        body: {
          error: {
            message: "Insufficient Permission",
            status: "PERMISSION_DENIED",
            errors: [{ reason: "insufficientPermissions" }],
          },
        },
      })),
    ).rejects.toThrow("include the calendar.readonly scope");

    await expect(
      runAction("calendar.list_calendars", {}, () => ({
        status: 403,
        body: {
          error: {
            message: "Forbidden",
            errors: [{ reason: "forbidden" }],
          },
        },
      })),
    ).rejects.toThrow("permission to do that on this calendar");

    await expect(
      runAction("calendar.get_event", { eventId: "gone" }, () => ({
        status: 410,
        body: { error: { message: "Resource has been deleted" } },
      })),
    ).rejects.toThrow("Google Calendar no longer has that resource");

    const accountInstall = installOf("calendar", "account");
    const { http } = fakeHttp(() => ({ body: { email: "ada@example.com" } }));
    expect(
      await accountInstall?.test?.({ values: installedValues(), http: http as never, net: noNet }),
    ).toBe("Connected as ada@example.com.");
  });
});

describe("calendar concurrent attendee changes", () => {
  test("respond to event is sent with the etag and redone once when the event changed", async () => {
    let reads = 0;
    let writes = 0;
    const { requests } = await runAction(
      "calendar.respond_to_event",
      { eventId: "evt_1", response: "declined" },
      (request): Reply => {
        if (request.method === "PATCH") {
          writes++;
          return writes === 1 ? { status: 412 } : { body: { id: "evt_1" } };
        }
        reads++;
        const others = reads === 1 ? "needsAction" : "accepted";
        return {
          body: {
            etag: `"${reads}"`,
            attendees: [
              { email: "ada@example.com", self: true },
              { email: "bob@example.com", responseStatus: others },
            ],
          },
        };
      },
    );
    const patches = requests.filter((request) => request.method === "PATCH");
    expect(patches.map((request) => request.headers?.["If-Match"])).toEqual(['"1"', '"2"']);
    expect(patches[1]?.json).toMatchObject({
      attendees: [
        { email: "ada@example.com", responseStatus: "declined" },
        { email: "bob@example.com", responseStatus: "accepted" },
      ],
    });
  });

  test("update event gives up after a second conflict", async () => {
    let writes = 0;
    await expect(
      runAction(
        "calendar.update_event",
        { eventId: "evt_1", attendeesMode: "add", attendees: "bob@example.com" },
        (request) => {
          if (request.method !== "PATCH") return { body: { etag: '"1"', attendees: [] } };
          writes++;
          return { status: 412 };
        },
      ),
    ).rejects.toThrow("changed by someone else");
    expect(writes).toBe(2);
  });
});
