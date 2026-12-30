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

async function runPoll(
  type: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  route: Route,
  limit = 20,
) {
  const definition = nodeOf(type);
  const poll = definition?.trigger?.poll;
  if (!definition || !poll) throw new Error(`${type} is not a poll trigger.`);
  const { http, requests } = fakeHttp(route);
  const result = await poll.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed: installedValues(),
    http,
    state,
    limit,
  } as never);
  return { ...result, requests: requests.filter((item) => !item.url.includes("oauth2")) };
}

function changed(id: string, created: string, updated: string, status = "confirmed"): JsonValue {
  return { id, status, summary: `Event ${id}`, created, updated };
}

function idsOf(items: JsonValue[]) {
  return items.map((item) => (item as { id: string }).id);
}

function queryOf(request: PluginHttpRequest | undefined) {
  return new URL(request!.url).searchParams;
}

function minutesFromNow(minutes: number) {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

describe("calendar change triggers", () => {
  const types = ["calendar.new_event", "calendar.event_updated", "calendar.event_cancelled"];
  const recent = () => minutesFromNow(-30);
  const at = (minutes: number) => minutesFromNow(-20 + minutes);

  test("all are poll triggers and the first check starts from now with no run", async () => {
    for (const type of [...types, "calendar.event_start"]) {
      expect(nodeOf(type)?.trigger?.kind).toBe("poll");
      expect(nodeOf(type)?.pollMinutes({ interval: "15" })).toBe(15);
    }
    const before = Date.now();
    const first = await runPoll("calendar.new_event", {}, null, () => ({
      body: { items: [changed("e1", at(0), at(0))] },
    }));
    expect(first.items).toEqual([]);
    expect(Date.parse((first.state as { since: string }).since)).toBeGreaterThanOrEqual(before);
    expect(queryOf(first.requests[0]).get("maxResults")).toBe("1");
  });

  test("each trigger picks its own events out of the changes since the cursor", async () => {
    const since = recent();
    const items = [
      changed("old", minutesFromNow(-9000), at(1)),
      changed("new", at(2), at(3)),
      changed("gone", minutesFromNow(-9000), at(4), "cancelled"),
    ];
    const run = (type: string) =>
      runPoll(type, { calendarId: "team@example.com", query: "sync" }, { since, ids: [] }, () => ({
        body: { items },
      }));
    const added = await run("calendar.new_event");
    const query = queryOf(added.requests[0]);
    expect(new URL(added.requests[0]!.url).pathname).toEndWith(
      "/calendars/team%40example.com/events",
    );
    expect(query.get("updatedMin")).toBe(since);
    expect(query.get("orderBy")).toBe("updated");
    expect(query.get("showDeleted")).toBe("true");
    expect(query.get("q")).toBe("sync");
    expect(idsOf(added.items)).toEqual(["new"]);
    expect(added.state).toEqual({ since: (items[1] as { created: string }).created, ids: ["new"] });
    const updated = await run("calendar.event_updated");
    expect(idsOf(updated.items)).toEqual(["old", "new"]);
    expect(updated.state).toEqual({
      since: (items[1] as { updated: string }).updated,
      ids: ["new"],
    });
    const cancelled = await run("calendar.event_cancelled");
    expect(idsOf(cancelled.items)).toEqual(["gone"]);
    expect(cancelled.items[0]).toMatchObject({ status: "cancelled" });
  });

  test("an event is handed out once, and again only after it changes", async () => {
    const since = recent();
    const items = [changed("e1", at(0), at(1))];
    const route: Route = () => ({ body: { items } });
    const second = await runPoll("calendar.event_updated", {}, { since, ids: [] }, route);
    expect(idsOf(second.items)).toEqual(["e1"]);
    const third = await runPoll("calendar.event_updated", {}, second.state, route);
    expect(third.items).toEqual([]);
    expect(third.state).toEqual(second.state);
    items[0] = changed("e1", at(0), at(5));
    const fourth = await runPoll("calendar.event_updated", {}, third.state, route);
    expect(idsOf(fourth.items)).toEqual(["e1"]);
    const created = await runPoll("calendar.new_event", {}, { since, ids: [] }, route);
    expect(idsOf(created.items)).toEqual(["e1"]);
    const edited = await runPoll("calendar.new_event", {}, created.state, route);
    expect(edited.items).toEqual([]);
  });

  test("new events past the limit are handed out on the next check, oldest first", async () => {
    const since = recent();
    const items = [
      changed("b", at(2), at(2)),
      changed("a", at(1), at(6)),
      changed("c", at(3), at(3)),
    ];
    const route: Route = () => ({ body: { items } });
    const second = await runPoll("calendar.new_event", {}, { since, ids: [] }, route, 2);
    expect(idsOf(second.items)).toEqual(["a", "b"]);
    const third = await runPoll("calendar.new_event", {}, second.state, route, 2);
    expect(idsOf(third.items)).toEqual(["c"]);
  });

  test("further pages are read while more changes are wanted", async () => {
    const since = recent();
    const { items, requests } = await runPoll(
      "calendar.event_updated",
      {},
      { since, ids: [] },
      (request): Reply =>
        queryOf(request).get("pageToken") === "next"
          ? { body: { items: [changed("e2", at(2), at(2))] } }
          : { body: { items: [changed("e1", at(1), at(1))], nextPageToken: "next" } },
    );
    expect(requests).toHaveLength(2);
    expect(idsOf(items)).toEqual(["e1", "e2"]);
  });

  test("a cursor that falls far behind is moved up, and one Google refuses starts over", async () => {
    const stale = { since: "2026-01-01T00:00:00.000Z", ids: ["e1"] };
    const before = Date.now();
    const idle = await runPoll("calendar.event_updated", {}, stale, () => ({
      body: { items: [] },
    }));
    const moved = Date.parse((idle.state as { since: string }).since);
    expect(moved).toBeGreaterThanOrEqual(before - 24 * 60 * 60_000);
    expect(moved).toBeLessThan(before);
    expect((idle.state as { ids: string[] }).ids).toEqual([]);
    const refused = await runPoll("calendar.event_updated", {}, stale, () => ({
      status: 410,
      body: {
        error: { message: "The requested minimum modification time lies too far in the past." },
      },
    }));
    expect(refused.items).toEqual([]);
    expect(Date.parse((refused.state as { since: string }).since)).toBeGreaterThanOrEqual(before);
  });
});

describe("calendar event start trigger", () => {
  const type = "calendar.event_start";

  function starting(id: string, minutes: number, extra: Record<string, JsonValue> = {}): JsonValue {
    return {
      id,
      status: "confirmed",
      start: { dateTime: minutesFromNow(minutes) },
      end: { dateTime: minutesFromNow(minutes + 30) },
      ...extra,
    };
  }

  function keysOf(state: JsonValue) {
    return Object.keys((state as { fired: Record<string, number> }).fired).map(
      (key) => key.split("@")[0],
    );
  }

  test("the first check remembers what is already within reach and starts no run", async () => {
    const before = Date.now();
    const items = [starting("running", -90), starting("begun", -10), starting("soon", 5)];
    const first = await runPoll(type, { minutesBefore: "10" }, null, () => ({ body: { items } }));
    expect(first.items).toEqual([]);
    expect(keysOf(first.state)).toEqual(["begun", "soon"]);
    const query = queryOf(first.requests[0]);
    expect(Date.parse(query.get("timeMin")!)).toBeGreaterThanOrEqual(before - 60 * 60_000);
    expect(Date.parse(query.get("timeMin")!)).toBeLessThan(before - 59 * 60_000);
    expect(Date.parse(query.get("timeMax")!)).toBeGreaterThanOrEqual(before + 10 * 60_000);
    expect(query.get("singleEvents")).toBe("true");
    expect(query.get("orderBy")).toBe("startTime");
  });

  test("events that come within reach start one run each, in start order", async () => {
    const items = [
      starting("running", -90),
      starting("soon", 8),
      starting("allday", 9, { start: { date: "2026-01-16" } }),
      starting("off", 10, { status: "cancelled" }),
      starting("later", 12),
    ];
    const route: Route = () => ({ body: { items } });
    const second = await runPoll(type, { minutesBefore: "15" }, { fired: {} }, route, 1);
    expect(idsOf(second.items)).toEqual(["soon"]);
    const third = await runPoll(type, { minutesBefore: "15" }, second.state, route, 1);
    expect(idsOf(third.items)).toEqual(["later"]);
    const fourth = await runPoll(type, { minutesBefore: "15" }, third.state, route);
    expect(fourth.items).toEqual([]);
    expect(keysOf(fourth.state)).toEqual(["soon", "later"]);
  });

  test("an event booked to start before one that already ran still starts a run", async () => {
    const standUp = starting("stand-up", 60);
    const config = { minutesBefore: "60" };
    const second = await runPoll(type, config, { fired: {} }, () => ({
      body: { items: [standUp] },
    }));
    expect(idsOf(second.items)).toEqual(["stand-up"]);
    const third = await runPoll(type, config, second.state, () => ({
      body: { items: [starting("booked-late", 45), standUp] },
    }));
    expect(idsOf(third.items)).toEqual(["booked-late"]);
    expect(keysOf(third.state)).toEqual(["stand-up", "booked-late"]);
  });

  test("an event moved to another time starts a run for its new start", async () => {
    const config = { minutesBefore: "30" };
    const second = await runPoll(type, config, { fired: {} }, () => ({
      body: { items: [starting("review", 20)] },
    }));
    const third = await runPoll(type, config, second.state, () => ({
      body: { items: [starting("review", 25)] },
    }));
    expect(idsOf(third.items)).toEqual(["review"]);
  });

  test("starts older than an hour are dropped from the state and never run", async () => {
    const fired = { "old@1": Date.now() - 2 * 60 * 60_000, "kept@2": Date.now() - 60_000 };
    const { items, state } = await runPoll(type, { minutesBefore: "0" }, { fired }, () => ({
      body: { items: [starting("missed", -300), starting("late", -20)] },
    }));
    expect(idsOf(items)).toEqual(["late"]);
    expect(keysOf(state)).toEqual(["kept", "late"]);
  });

  test("minutes before must be a whole number in range", async () => {
    const state = { fired: {} };
    await expect(runPoll(type, { minutesBefore: "soon" }, state, () => ({}))).rejects.toThrow(
      "whole number from 0 to 1440",
    );
    await expect(runPoll(type, { minutesBefore: "2000" }, state, () => ({}))).rejects.toThrow(
      "whole number from 0 to 1440",
    );
  });
});
