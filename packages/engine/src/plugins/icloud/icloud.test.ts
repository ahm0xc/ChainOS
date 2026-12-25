import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf } from "../registry.ts";
import { parseXml } from "../xml.ts";
import { parseCalendar, serializeCalendar } from "./ics.ts";
import { expandRule, parseRule } from "./recurrence.ts";
import { formatMoment, momentOf } from "./time.ts";

type Reply = Partial<HttpResponseOutput>;

type Route = (request: PluginHttpRequest) => Reply | undefined;

type JsonRecord = { [key: string]: JsonValue };

const home = "https://p42-caldav.icloud.com/1234567/calendars/";

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return { appleId: `ada${counter}@icloud.com`, password: "abcd-efgh-ijkl-mnop" };
}

function multistatus(responses: string) {
  return `<?xml version="1.0" encoding="UTF-8"?><multistatus xmlns="DAV:">${responses}</multistatus>`;
}

function propResponse(href: string, props: string) {
  return `<response><href>${href}</href><propstat><prop>${props}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;
}

function calendarEntry(id: string, name: string, extra = "") {
  return propResponse(
    `/1234567/calendars/${id}/`,
    `<displayname>${name}</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"><comp name="VEVENT"/></supported-calendar-component-set>${extra}`,
  );
}

const calendarList = multistatus(
  [
    propResponse("/1234567/calendars/", "<resourcetype><collection/></resourcetype>"),
    calendarEntry(
      "home",
      "Home",
      '<calendar-color xmlns="http://apple.com/ns/ical/">#1BADF8FF</calendar-color><getctag xmlns="http://calendarserver.org/ns/">ctag-1</getctag><current-user-privilege-set><privilege><read/></privilege><privilege><write/></privilege></current-user-privilege-set>',
    ),
    calendarEntry(
      "shared",
      "Team &amp; Friends",
      "<current-user-privilege-set><privilege><read/></privilege></current-user-privilege-set>",
    ),
    propResponse(
      "/1234567/calendars/tasks/",
      '<displayname>Reminders</displayname><resourcetype><collection/><calendar xmlns="urn:ietf:params:xml:ns:caldav"/></resourcetype><supported-calendar-component-set xmlns="urn:ietf:params:xml:ns:caldav"><comp name="VTODO"/></supported-calendar-component-set>',
    ),
  ].join(""),
);

function discovery(request: PluginHttpRequest): Reply | undefined {
  if (request.method !== "PROPFIND") return undefined;
  if (request.url === "https://caldav.icloud.com/") {
    return {
      body: multistatus(
        propResponse(
          "/",
          "<current-user-principal><href>/1234567/principal/</href></current-user-principal>",
        ),
      ),
    };
  }
  if (request.url === "https://caldav.icloud.com/1234567/principal/") {
    return {
      body: multistatus(
        propResponse(
          "/1234567/principal/",
          `<calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">https://p42-caldav.icloud.com:443/1234567/calendars/</href></calendar-home-set>`,
        ),
      ),
    };
  }
  if (request.url === home) return { body: calendarList };
  return undefined;
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply: Reply = route(input) ?? discovery(input) ?? { status: 404 };
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? "",
        };
      },
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  route: Route = () => undefined,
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
    output: result.output as JsonRecord,
    requests,
    calls: requests.filter((item) => item.method !== "PROPFIND"),
  };
}

function ics(...eventLines: string[][]) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Apple Inc.//iOS 18.0//EN",
    ...eventLines.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

function report(resources: { id: string; data: string }[]) {
  return multistatus(
    resources
      .map((resource) =>
        propResponse(
          `/1234567/calendars/home/${resource.id}.ics`,
          `<getetag>"etag-${resource.id}"</getetag><calendar-data xmlns="urn:ietf:params:xml:ns:caldav"><![CDATA[${resource.data}]]></calendar-data>`,
        ),
      )
      .join(""),
  );
}

function expand(rule: string, start: string, from: string, until: string, params = {}) {
  const expansion = expandRule({
    rule: parseRule(rule)!,
    start: momentOf(start, params)!,
    durationMs: 3_600_000,
    fromMs: Date.parse(from),
    untilMs: Date.parse(until),
    fallbackZone: null,
    budget: { steps: 100_000 },
  });
  const frame = momentOf(start, params)!;
  return expansion.starts.map((local) => formatMoment({ ...frame, local }));
}

describe("icloud plugin", () => {
  test("list calendars discovers the account and keeps event calendars", async () => {
    const installed = installedValues();
    const { output, requests } = await runAction("icloud.list_calendars", {}, undefined, installed);
    expect(requests.map((item) => [item.method, item.url])).toEqual([
      ["PROPFIND", "https://caldav.icloud.com/"],
      ["PROPFIND", "https://caldav.icloud.com/1234567/principal/"],
      ["PROPFIND", home],
    ]);
    expect(requests[0]!.headers?.Authorization).toBe(
      `Basic ${Buffer.from(`${installed.appleId}:abcd-efgh-ijkl-mnop`).toString("base64")}`,
    );
    expect(requests[0]!.headers?.Depth).toBe("0");
    expect(requests[2]!.headers?.Depth).toBe("1");
    expect(output).toEqual({
      calendars: [
        { id: "home", name: "Home", color: "#1BADF8FF", readOnly: false, ctag: "ctag-1" },
        { id: "shared", name: "Team & Friends", color: null, readOnly: true, ctag: null },
      ],
      count: 2,
    });

    const again = await runAction("icloud.list_calendars", {}, undefined, installed);
    expect(again.requests.map((item) => item.url)).toEqual([home]);
  });

  test("list events expands a series in its own time zone", async () => {
    const weekly = ics(
      [
        "UID:weekly",
        "SUMMARY:Weekly sync",
        "DTSTART;TZID=America/New_York:20260302T090000",
        "DTEND;TZID=America/New_York:20260302T100000",
        "RRULE:FREQ=WEEKLY;BYDAY=MO",
        "EXDATE;TZID=America/New_York:20260316T090000",
      ],
      [
        "UID:weekly",
        "SUMMARY:Weekly sync (moved)",
        "RECURRENCE-ID;TZID=America/New_York:20260323T090000",
        "DTSTART;TZID=America/New_York:20260324T140000",
        "DTEND;TZID=America/New_York:20260324T150000",
      ],
    );
    const offsite = ics([
      "UID:offsite",
      "SUMMARY:Offsite\\, day one",
      "LOCATION:Hudson Hall",
      "DTSTART;VALUE=DATE:20260310",
      "DTEND;VALUE=DATE:20260311",
    ]);
    const { output, calls } = await runAction(
      "icloud.list_events",
      { calendar: "Home", timeMin: "2026-03-01", timeMax: "2026-04-01", timeZone: "UTC" },
      (request) =>
        request.method === "REPORT"
          ? {
              status: 207,
              body: report([
                { id: "weekly", data: weekly },
                { id: "offsite", data: offsite },
              ]),
            }
          : undefined,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${home}home/`);
    expect(calls[0]!.headers?.Depth).toBe("1");
    expect(calls[0]!.body).toContain('start="20260301T000000Z" end="20260401T000000Z"');
    const events = output.events as JsonRecord[];
    expect(events.map((event) => [event.summary, event.start, event.end])).toEqual([
      ["Weekly sync", "2026-03-02T09:00:00-05:00", "2026-03-02T10:00:00-05:00"],
      ["Weekly sync", "2026-03-09T09:00:00-04:00", "2026-03-09T10:00:00-04:00"],
      ["Offsite, day one", "2026-03-10", "2026-03-11"],
      ["Weekly sync (moved)", "2026-03-24T14:00:00-04:00", "2026-03-24T15:00:00-04:00"],
      ["Weekly sync", "2026-03-30T09:00:00-04:00", "2026-03-30T10:00:00-04:00"],
    ]);
    expect(events[0]).toMatchObject({
      id: "weekly",
      calendarId: "home",
      uid: "weekly",
      allDay: false,
      timeZone: "America/New_York",
      recurring: true,
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO", "EXDATE;TZID=America/New_York:20260316T090000"],
      etag: '"etag-weekly"',
    });
    expect(events[2]).toMatchObject({ allDay: true, recurring: false, location: "Hudson Hall" });
    expect(output).toMatchObject({
      count: 5,
      hasMore: false,
      calendarId: "home",
      calendarName: "Home",
      from: "2026-03-01T00:00:00.000Z",
      until: "2026-04-01T00:00:00.000Z",
    });
  });

  test("list events filters by text, limits results and can keep a series whole", async () => {
    const daily = ics([
      "UID:daily",
      "SUMMARY:Standup",
      "DTSTART:20260301T100000Z",
      "DURATION:PT15M",
      "RRULE:FREQ=DAILY",
    ]);
    const route: Route = (request) =>
      request.method === "REPORT" ? { body: report([{ id: "daily", data: daily }]) } : undefined;
    const limited = await runAction(
      "icloud.list_events",
      {
        calendar: "home",
        query: "STAND",
        timeMin: "2026-03-05",
        timeMax: "2026-03-10",
        maxResults: "2",
      },
      route,
    );
    expect((limited.output.events as JsonRecord[]).map((event) => event.start)).toEqual([
      "2026-03-05T10:00:00Z",
      "2026-03-06T10:00:00Z",
    ]);
    expect(limited.output).toMatchObject({ count: 2, hasMore: true });

    const whole = await runAction(
      "icloud.list_events",
      { calendar: "home", timeMin: "2026-03-05", timeMax: "2026-03-10", expandRecurring: "no" },
      route,
    );
    expect((whole.output.events as JsonRecord[]).map((event) => [event.start, event.end])).toEqual([
      ["2026-03-01T10:00:00Z", "2026-03-01T10:15:00Z"],
    ]);

    const none = await runAction(
      "icloud.list_events",
      { calendar: "home", query: "retro", timeMin: "2026-03-05", timeMax: "2026-03-10" },
      route,
    );
    expect(none.output).toMatchObject({ events: [], count: 0, hasMore: false });
  });

  test("get event reads one resource and shapes guests", async () => {
    const data = ics([
      "UID:review",
      "SUMMARY:Design review",
      "DESCRIPTION:Line one\\nLine two",
      "URL:https://example.com/agenda",
      "STATUS:TENTATIVE",
      "TRANSP:TRANSPARENT",
      "DTSTART:20260115T140000Z",
      "DTEND:20260115T150000Z",
      "CREATED:20260108T142231Z",
      "LAST-MODIFIED:20260108T142502Z",
      "ORGANIZER;CN=Ada Lovelace:mailto:ada@icloud.com",
      'ATTENDEE;CN="Hopper, Grace";PARTSTAT=NEEDS-ACTION;ROLE=OPT-PARTICIPANT:mailto:grace@example.com',
    ]);
    const { output, calls } = await runAction(
      "icloud.get_event",
      { calendar: "home", eventId: "review.ics" },
      (request) =>
        request.method === "GET" ? { headers: { etag: '"etag-9"' }, body: data } : undefined,
    );
    expect(calls.map((item) => [item.method, item.url])).toEqual([
      ["GET", `${home}home/review.ics`],
    ]);
    expect(output).toEqual({
      id: "review",
      calendarId: "home",
      uid: "review",
      summary: "Design review",
      description: "Line one\nLine two",
      location: null,
      url: "https://example.com/agenda",
      status: "tentative",
      allDay: false,
      start: "2026-01-15T14:00:00Z",
      end: "2026-01-15T15:00:00Z",
      timeZone: "UTC",
      created: "2026-01-08T14:22:31Z",
      updated: "2026-01-08T14:25:02Z",
      organizer: { email: "ada@icloud.com", name: "Ada Lovelace" },
      attendees: [
        {
          email: "grace@example.com",
          name: "Hopper, Grace",
          responseStatus: "needsAction",
          optional: true,
        },
      ],
      recurrence: [],
      recurring: false,
      transparency: "transparent",
      etag: '"etag-9"',
      unexpandedSeries: false,
    });
  });

  test("create event writes a new calendar object with its time zone", async () => {
    const { output, calls } = await runAction(
      "icloud.create_event",
      {
        calendar: "Home",
        summary: "Kickoff; phase 1, with a title long enough that the line has to be folded twice",
        start: "2026-01-15T09:00",
        end: "2026-01-15T10:30",
        timeZone: "America/New_York",
        description: "Agenda:\nIntro",
        location: "Room 4B",
        showAs: "free",
        recurrence: "rrule:FREQ=WEEKLY;COUNT=5",
      },
      (request) =>
        request.method === "PUT" ? { status: 201, headers: { etag: '"etag-new"' } } : undefined,
    );
    expect(calls).toHaveLength(1);
    const put = calls[0]!;
    const uid = String(output.uid);
    expect(put.url).toBe(`${home}home/${uid}.ics`);
    expect(put.headers).toMatchObject({
      "If-None-Match": "*",
      "Content-Type": "text/calendar; charset=utf-8",
    });
    expect(put.retries).toBe(0);
    const body = String(put.body);
    expect(body.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    const unfolded = body.replace(/\r\n /g, "");
    expect(unfolded).toContain(
      "SUMMARY:Kickoff\\; phase 1\\, with a title long enough that the line has to be folded twice",
    );
    expect(unfolded).toContain("DTSTART;TZID=America/New_York:20260115T090000");
    expect(unfolded).toContain("DTEND;TZID=America/New_York:20260115T103000");
    expect(unfolded).toContain("DESCRIPTION:Agenda:\\nIntro");
    expect(unfolded).toContain("TRANSP:TRANSPARENT");
    expect(unfolded).toContain("SEQUENCE:0");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;COUNT=5");
    expect(unfolded).toContain(
      [
        "BEGIN:VTIMEZONE",
        "TZID:America/New_York",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:-0500",
        "TZOFFSETTO:-0500",
        "END:STANDARD",
        "BEGIN:DAYLIGHT",
        "DTSTART:20250309T020000",
        "TZOFFSETFROM:-0500",
        "TZOFFSETTO:-0400",
        "END:DAYLIGHT",
        "BEGIN:STANDARD",
        "DTSTART:20251102T020000",
        "TZOFFSETFROM:-0400",
        "TZOFFSETTO:-0500",
        "END:STANDARD",
      ].join("\r\n"),
    );
    expect(output).toMatchObject({
      id: uid,
      calendarId: "home",
      start: "2026-01-15T09:00:00-05:00",
      end: "2026-01-15T10:30:00-05:00",
      timeZone: "America/New_York",
      location: "Room 4B",
      recurring: true,
      transparency: "transparent",
      etag: '"etag-new"',
    });
  });

  test("create event stores all-day and offset times without a time zone", async () => {
    const route: Route = (request) => (request.method === "PUT" ? { status: 201 } : undefined);
    const allDay = await runAction(
      "icloud.create_event",
      { calendar: "home", summary: "Offsite", allDay: "yes", start: "2026-01-16" },
      route,
    );
    const allDayBody = String(allDay.calls[0]!.body);
    expect(allDayBody).toContain("DTSTART;VALUE=DATE:20260116");
    expect(allDayBody).toContain("DTEND;VALUE=DATE:20260117");
    expect(allDayBody).not.toContain("VTIMEZONE");
    expect(allDay.output).toMatchObject({ allDay: true, start: "2026-01-16", end: "2026-01-17" });

    const timed = await runAction(
      "icloud.create_event",
      {
        calendar: "home",
        summary: "Call",
        start: "2026-01-15T09:00:00-05:00",
        end: "2026-01-15T09:30:00-05:00",
      },
      route,
    );
    expect(String(timed.calls[0]!.body)).toContain("DTSTART:20260115T140000Z");
    expect(timed.output).toMatchObject({ start: "2026-01-15T14:00:00Z", timeZone: "UTC" });

    await expect(
      runAction(
        "icloud.create_event",
        {
          calendar: "home",
          summary: "Call",
          start: "2026-01-15T10:00:00Z",
          end: "2026-01-15T09:00:00Z",
        },
        route,
      ),
    ).rejects.toThrow("End time must be after Start time.");
  });

  test("update event keeps what it does not change and guards against lost edits", async () => {
    const stored = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Apple Inc.//iOS 18.0//EN",
      "BEGIN:VEVENT",
      "UID:review",
      "SUMMARY:Design review",
      "DTSTART;TZID=Europe/Paris:20260115T140000",
      "DTEND;TZID=Europe/Paris:20260115T150000",
      "SEQUENCE:2",
      "X-APPLE-TRAVEL-ADVISORY-BEHAVIOR:AUTOMATIC",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT15M",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const route: Route = (request) => {
      if (request.method === "GET") return { headers: { etag: '"etag-1"' }, body: stored };
      if (request.method === "PUT") return { status: 204, headers: { etag: '"etag-2"' } };
      return undefined;
    };
    const { output, calls } = await runAction(
      "icloud.update_event",
      {
        calendar: "home",
        eventId: "review",
        summary: "Design review v2",
        start: "2026-01-15T14:30",
      },
      route,
    );
    expect(calls.map((item) => item.method)).toEqual(["GET", "PUT"]);
    const put = calls[1]!;
    expect(put.headers).toMatchObject({ "If-Match": '"etag-1"' });
    const body = String(put.body);
    expect(body).toContain("SUMMARY:Design review v2");
    expect(body).toContain("DTSTART;TZID=Europe/Paris:20260115T143000");
    expect(body).toContain("DTEND;TZID=Europe/Paris:20260115T150000");
    expect(body).toContain("SEQUENCE:3");
    expect(body).toContain("X-APPLE-TRAVEL-ADVISORY-BEHAVIOR:AUTOMATIC");
    expect(body).toContain("BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M\r\nEND:VALARM");
    expect(body).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Paris");
    expect(output).toMatchObject({
      id: "review",
      summary: "Design review v2",
      start: "2026-01-15T14:30:00+01:00",
      end: "2026-01-15T15:00:00+01:00",
      etag: '"etag-2"',
    });

    await expect(
      runAction(
        "icloud.update_event",
        { calendar: "home", eventId: "review", start: "2026-01-15T16:00" },
        route,
      ),
    ).rejects.toThrow("End time must be after Start time.");

    await expect(
      runAction(
        "icloud.update_event",
        { calendar: "home", eventId: "review", location: "4B" },
        (request) => (request.method === "PUT" ? { status: 412 } : route(request)),
      ),
    ).rejects.toThrow("changed on iCloud while it was being updated");
  });

  test("delete event removes the resource", async () => {
    const { output, calls } = await runAction(
      "icloud.delete_event",
      { calendar: "home", eventId: "review" },
      (request) => (request.method === "DELETE" ? { status: 204 } : undefined),
    );
    expect(calls.map((item) => [item.method, item.url, item.retries])).toEqual([
      ["DELETE", `${home}home/review.ics`, 0],
    ]);
    expect(output).toEqual({ deleted: true, calendarId: "home", eventId: "review" });
  });

  test("explains failures in plain words", async () => {
    await expect(runAction("icloud.list_calendars", {}, () => ({ status: 401 }))).rejects.toThrow(
      "did not accept the Apple Account email or app-specific password",
    );
    await expect(
      runAction("icloud.get_event", { calendar: "Vacation", eventId: "x" }),
    ).rejects.toThrow("iCloud has no calendar named Vacation");
    await expect(
      runAction("icloud.get_event", { calendar: "home", eventId: "missing" }),
    ).rejects.toThrow("iCloud could not find the event missing in Home.");
    await expect(
      runAction("icloud.delete_event", { calendar: "shared", eventId: "x" }),
    ).rejects.toThrow("Team & Friends is read-only for this Apple Account.");
    await expect(
      runAction("icloud.get_event", { calendar: "home", eventId: "a/b" }),
    ).rejects.toThrow("a/b is not an iCloud event ID.");
  });

  test("retries a read once when iCloud is busy", async () => {
    let reports = 0;
    const { output, calls } = await runAction(
      "icloud.list_events",
      { calendar: "home", timeMin: "2026-03-01", timeMax: "2026-03-02" },
      (request) => {
        if (request.method !== "REPORT") return undefined;
        reports++;
        return reports === 1 ? { status: 503 } : { body: multistatus("") };
      },
    );
    expect(calls).toHaveLength(2);
    expect(output.count).toBe(0);
  });

  test("install test reports the account and its calendars", async () => {
    const install = installOf("icloud", "account");
    const values = installedValues();
    const { http } = fakeHttp(() => undefined);
    expect(await install?.test?.({ values, http } as never)).toBe(
      `Connected as ${values.appleId}. Found 2 calendars.`,
    );
  });
});

describe("icloud recurrence", () => {
  test("expands monthly and yearly rules", () => {
    expect(
      expand("FREQ=MONTHLY;BYDAY=-1FR", "20260130T170000Z", "2026-01-01", "2026-05-01"),
    ).toEqual([
      "2026-01-30T17:00:00Z",
      "2026-02-27T17:00:00Z",
      "2026-03-27T17:00:00Z",
      "2026-04-24T17:00:00Z",
    ]);
    expect(expand("FREQ=MONTHLY", "20260131T080000Z", "2026-01-01", "2026-06-01")).toEqual([
      "2026-01-31T08:00:00Z",
      "2026-03-31T08:00:00Z",
      "2026-05-31T08:00:00Z",
    ]);
    expect(
      expand(
        "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1",
        "20260101",
        "2026-01-01",
        "2026-04-01",
      ),
    ).toEqual(["2026-01-01", "2026-02-02", "2026-03-02"]);
    expect(expand("FREQ=YEARLY", "20240229", "2024-01-01", "2033-01-01")).toEqual([
      "2024-02-29",
      "2028-02-29",
      "2032-02-29",
    ]);
  });

  test("honours interval, count and until", () => {
    expect(
      expand(
        "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;COUNT=5",
        "20260106T090000Z",
        "2026-01-01",
        "2027-01-01",
      ),
    ).toEqual([
      "2026-01-06T09:00:00Z",
      "2026-01-08T09:00:00Z",
      "2026-01-20T09:00:00Z",
      "2026-01-22T09:00:00Z",
      "2026-02-03T09:00:00Z",
    ]);
    expect(expand("FREQ=DAILY;COUNT=10", "20260101T090000Z", "2026-01-09", "2027-01-01")).toEqual([
      "2026-01-09T09:00:00Z",
      "2026-01-10T09:00:00Z",
    ]);
    expect(
      expand("FREQ=DAILY;UNTIL=20260103T140000Z", "20260101T090000", "2026-01-01", "2026-02-01", {
        TZID: "America/New_York",
      }),
    ).toEqual([
      "2026-01-01T09:00:00-05:00",
      "2026-01-02T09:00:00-05:00",
      "2026-01-03T09:00:00-05:00",
    ]);
  });

  test("counts a start that the rule does not match", () => {
    expect(
      expand("FREQ=WEEKLY;BYDAY=TU;COUNT=3", "20260105T090000Z", "2026-01-01", "2027-01-01"),
    ).toEqual(["2026-01-06T09:00:00Z", "2026-01-13T09:00:00Z"]);
  });

  test("skips ahead to the range without losing the rhythm of the series", () => {
    expect(expand("FREQ=DAILY;INTERVAL=3", "19700101T090000Z", "2026-03-01", "2026-03-08")).toEqual(
      ["2026-03-02T09:00:00Z", "2026-03-05T09:00:00Z"],
    );
    expect(
      expand("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", "19700101T090000Z", "2026-03-01", "2026-04-01"),
    ).toEqual(["2026-03-12T09:00:00Z", "2026-03-26T09:00:00Z"]);
    expect(
      expand("FREQ=MONTHLY;INTERVAL=5", "19700115T090000Z", "2026-01-01", "2027-01-01"),
    ).toEqual(["2026-04-15T09:00:00Z", "2026-09-15T09:00:00Z"]);
    expect(
      expand("FREQ=YEARLY;INTERVAL=4", "19720229T090000Z", "2026-01-01", "2033-01-01"),
    ).toEqual(["2028-02-29T09:00:00Z", "2032-02-29T09:00:00Z"]);
  });

  test("declines rules it cannot expand", () => {
    expect(parseRule("FREQ=HOURLY")).toBeNull();
    expect(parseRule("FREQ=YEARLY;BYWEEKNO=20")).toBeNull();
    expect(parseRule("FREQ=WEEKLY;BYDAY=XX")).toBeNull();
  });
});

describe("icloud list events edge cases", () => {
  const list = (data: string, config: Record<string, JsonValue> = {}) =>
    runAction(
      "icloud.list_events",
      { calendar: "home", timeMin: "2026-03-01", timeMax: "2026-03-05", ...config },
      (request) =>
        request.method === "REPORT" ? { body: report([{ id: "series", data }]) } : undefined,
    );

  test("an override in another time zone replaces its occurrence", async () => {
    const { output } = await list(
      ics(
        [
          "UID:series",
          "SUMMARY:Sync",
          "DTSTART;TZID=America/New_York:20260302T090000",
          "DTEND;TZID=America/New_York:20260302T100000",
          "RRULE:FREQ=DAILY;COUNT=2",
        ],
        [
          "UID:series",
          "SUMMARY:Sync moved",
          "RECURRENCE-ID;TZID=Europe/London:20260303T140000",
          "DTSTART;TZID=America/New_York:20260303T110000",
          "DTEND;TZID=America/New_York:20260303T120000",
        ],
      ),
    );
    expect((output.events as JsonRecord[]).map((event) => event.start)).toEqual([
      "2026-03-02T09:00:00-05:00",
      "2026-03-03T11:00:00-05:00",
    ]);
  });

  test("a series that cannot be expanded is marked", async () => {
    const { output } = await list(
      ics(["UID:series", "SUMMARY:Hourly", "DTSTART:20250101T090000Z", "RRULE:FREQ=HOURLY"]),
    );
    expect(output).toMatchObject({
      hasMore: true,
      events: [{ start: "2025-01-01T09:00:00Z", unexpandedSeries: true }],
    });
  });

  test("many old series with a UTC end stay quick and complete", async () => {
    const series = ics([
      "UID:series",
      "DTSTART;TZID=America/New_York:19700101T090000",
      "RRULE:FREQ=DAILY;UNTIL=20991231T000000Z",
    ]);
    const startedAt = performance.now();
    const { output } = await runAction(
      "icloud.list_events",
      { calendar: "home", timeMin: "2026-03-01", timeMax: "2026-03-31", maxResults: "250" },
      (request) =>
        request.method === "REPORT"
          ? {
              body: report(
                Array.from({ length: 100 }, (_, index) => ({ id: `s${index}`, data: series })),
              ),
            }
          : undefined,
    );
    expect(performance.now() - startedAt).toBeLessThan(1500);
    expect(output).toMatchObject({ count: 250, hasMore: true });
    const first = (output.events as JsonRecord[])[0]!;
    expect(first.start).toBe("2026-03-01T09:00:00-05:00");
  });
});

describe("icloud parsers", () => {
  test("xml drops prefixes and decodes text", () => {
    const root = parseXml(
      '<?xml version="1.0"?><D:a xmlns:D="DAV:"><D:b x:name="V&amp;W"/><c>1 &lt; 2 &#38; <![CDATA[<raw>]]></c></D:a>',
    );
    const a = root.children[0]!;
    expect(a.name).toBe("a");
    expect(a.children.map((child) => child.name)).toEqual(["b", "c"]);
    expect(a.children[0]!.attributes.name).toBe("V&W");
    expect(a.children[1]!.text).toBe("1 < 2 & <raw>");
  });

  test("ics round-trips lines it does not understand", () => {
    const source = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      'ATTENDEE;CN="Hopper: Grace";X-NUM=1:mailto:grace@example.com',
      "DESCRIPTION:A long description that is folded over more than one line so th",
      " at it has to be joined again when it is read.",
      "not a property",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ].join("\r\n");
    const calendar = parseCalendar(source)!;
    const event = calendar.components[0]!;
    expect(event.properties[0]).toMatchObject({
      name: "ATTENDEE",
      params: { CN: "Hopper: Grace", "X-NUM": "1" },
      value: "mailto:grace@example.com",
    });
    expect(event.properties[1]!.value).toEndWith("when it is read.");
    expect(serializeCalendar(calendar)).toBe(source);
  });
});
