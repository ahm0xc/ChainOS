import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp } from "../contract.ts";
import type { XmlNode } from "../xml.ts";
import { childOf, childrenOf, descendantOf, escapeXml, parseXml } from "../xml.ts";

export type DavCall = {
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  signal?: AbortSignal;
};

type DavRequest = {
  method: "GET" | "PUT" | "DELETE" | "PROPFIND" | "REPORT";
  url: string;
  depth?: "0" | "1";
  body?: string;
  contentType?: string;
  headers?: Record<string, string>;
  missing?: string;
  conflict?: string;
};

export type ICloudCalendar = {
  id: string;
  name: string;
  color: string | null;
  readOnly: boolean;
  ctag: string | null;
  url: string;
};

export type CalendarResource = { id: string; etag: string | null; data: string };

type DavEntry = { href: string; props: XmlNode[] };

type CachedHome = { url: string; expiresAt: number };

const entryUrl = "https://caldav.icloud.com/";
const homeTtlMs = 3_600_000;
const retryDelayMs = 1000;
const xmlType = "application/xml; charset=utf-8";
const xmlHead = '<?xml version="1.0" encoding="UTF-8"?>';
const reinstallHint =
  "Create a new app-specific password at account.apple.com, then add the plugin again with it.";

const homeCache = new Map<string, CachedHome>();

const principalBody = `${xmlHead}<D:propfind xmlns:D="DAV:"><D:prop><D:current-user-principal/></D:prop></D:propfind>`;

const homeBody = `${xmlHead}<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-home-set/></D:prop></D:propfind>`;

const calendarsBody = `${xmlHead}<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/" xmlns:S="http://calendarserver.org/ns/"><D:prop><D:displayname/><D:resourcetype/><D:current-user-privilege-set/><C:supported-calendar-component-set/><A:calendar-color/><S:getctag/></D:prop></D:propfind>`;

function credentialsOf(installed: InstallValues | null | undefined) {
  const appleId = installed?.appleId?.trim() ?? "";
  const password = installed?.password?.trim() ?? "";
  if (!appleId || !password) {
    throw new Error("The plugin has no Apple Account email or app-specific password.");
  }
  return { appleId, password };
}

function bodyTextOf(response: HttpResponseOutput) {
  return typeof response.body === "string" ? response.body : "";
}

function detailOf(response: HttpResponseOutput) {
  const error = descendantOf(parseXml(bodyTextOf(response)), "error");
  return error?.children[0]?.name ?? null;
}

function failureOf(response: HttpResponseOutput, request: DavRequest) {
  const { status } = response;
  if (status === 401) {
    return `iCloud did not accept the Apple Account email or app-specific password. ${reinstallHint}`;
  }
  if (status === 403) {
    const detail = detailOf(response);
    return detail
      ? `iCloud refused the request (${detail}). The calendar may be read-only for this account.`
      : "iCloud refused the request. The calendar may be read-only for this account.";
  }
  if (status === 404) return `iCloud could not find ${request.missing ?? "that resource"}.`;
  if (status === 412) {
    return request.conflict ?? "iCloud did not make the change because the event has changed.";
  }
  if (status === 429) return "iCloud is rate limiting these requests. Try again in a moment.";
  if (status >= 500) {
    return `iCloud is not available right now (status ${status}). Try again in a moment.`;
  }
  return `iCloud rejected the request with status ${status}.`;
}

// Only reads are sent again, because a repeated PUT or DELETE could apply a change twice.
export async function sendDav(call: DavCall, request: DavRequest): Promise<HttpResponseOutput> {
  const { appleId, password } = credentialsOf(call.installed);
  const isRead = request.method !== "PUT" && request.method !== "DELETE";
  const headers: Record<string, string> = {
    Authorization: `Basic ${Buffer.from(`${appleId}:${password}`, "utf8").toString("base64")}`,
    "User-Agent": "ChainOS",
    ...(request.depth ? { Depth: request.depth } : {}),
    ...(request.body !== undefined ? { "Content-Type": request.contentType ?? xmlType } : {}),
    ...request.headers,
  };
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      method: request.method,
      url: request.url,
      headers,
      body: request.body ?? null,
      retries: isRead ? 2 : 0,
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response;
    const isTransient = response.status === 429 || response.status >= 500;
    if (!isRead || !isTransient || attempt > 0) throw new Error(failureOf(response, request));
    await sleep(retryDelayMs, call.signal);
  }
}

function entriesOf(response: HttpResponseOutput): DavEntry[] {
  const multistatus = childOf(parseXml(bodyTextOf(response)), "multistatus");
  if (!multistatus) throw new Error("iCloud sent a reply that could not be read.");
  return childrenOf(multistatus, "response").map((entry) => ({
    href: childOf(entry, "href")?.text.trim() ?? "",
    props: childrenOf(entry, "propstat")
      .filter((propstat) => / 2\d\d/.test(childOf(propstat, "status")?.text ?? " 200"))
      .flatMap((propstat) => childOf(propstat, "prop")?.children ?? []),
  }));
}

function propOf(entry: DavEntry, name: string) {
  return entry.props.find((prop) => prop.name === name) ?? null;
}

// iCloud answers from a numbered host and sometimes names another host in an href, so only its path is kept.
function urlOf(href: string, base: string) {
  const path = new URL(href, base).pathname;
  return new URL(path, base).toString();
}

function lastSegmentOf(url: string) {
  const segments = new URL(url).pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

async function discoveredHrefOf(call: DavCall, url: string, body: string, property: string) {
  const response = await sendDav(call, { method: "PROPFIND", url, depth: "0", body });
  for (const entry of entriesOf(response)) {
    const href = childOf(propOf(entry, property), "href")?.text.trim();
    const found = href ? new URL(href, url) : null;
    if (found?.protocol === "https:") return found.toString();
  }
  throw new Error(
    `iCloud did not return a calendar account for this Apple Account. ${reinstallHint}`,
  );
}

export async function homeOf(call: DavCall, options: { fresh?: boolean } = {}) {
  const key = credentialsOf(call.installed).appleId.toLowerCase();
  const cached = homeCache.get(key);
  if (cached && !options.fresh && cached.expiresAt > Date.now()) return cached.url;
  const principal = await discoveredHrefOf(call, entryUrl, principalBody, "current-user-principal");
  const home = await discoveredHrefOf(call, principal, homeBody, "calendar-home-set");
  homeCache.set(key, { url: home, expiresAt: Date.now() + homeTtlMs });
  return home;
}

function isWritable(entry: DavEntry) {
  const privileges = propOf(entry, "current-user-privilege-set");
  if (!privileges) return true;
  const granted = childrenOf(privileges, "privilege").flatMap((item) =>
    item.children.map((child) => child.name),
  );
  return granted.some((name) => name === "write" || name === "write-content" || name === "all");
}

function holdsEvents(entry: DavEntry) {
  if (!childOf(propOf(entry, "resourcetype"), "calendar")) return false;
  const components = childrenOf(propOf(entry, "supported-calendar-component-set"), "comp").map(
    (item) => (item.attributes.name ?? "").toUpperCase(),
  );
  return components.length === 0 || components.includes("VEVENT");
}

export async function listCalendars(
  call: DavCall,
  options: { fresh?: boolean } = {},
): Promise<ICloudCalendar[]> {
  const home = await homeOf(call, options);
  const response = await sendDav(call, {
    method: "PROPFIND",
    url: home,
    depth: "1",
    body: calendarsBody,
  });
  return entriesOf(response)
    .filter(holdsEvents)
    .map((entry) => {
      const url = urlOf(entry.href, home);
      const id = lastSegmentOf(url);
      return {
        id,
        name: propOf(entry, "displayname")?.text.trim() || id,
        color: propOf(entry, "calendar-color")?.text.trim() || null,
        readOnly: !isWritable(entry),
        ctag: propOf(entry, "getctag")?.text.trim() || null,
        url: url.endsWith("/") ? url : `${url}/`,
      };
    });
}

export async function calendarOf(call: DavCall, value: JsonValue): Promise<ICloudCalendar> {
  const wanted = textOf(value).trim();
  if (!wanted) throw new Error("Enter a calendar name or ID.");
  const calendars = await listCalendars(call);
  const byId = calendars.find((calendar) => calendar.id === wanted);
  if (byId) return byId;
  const byName = calendars.filter(
    (calendar) => calendar.name.toLowerCase() === wanted.toLowerCase(),
  );
  if (byName.length > 1) {
    throw new Error(
      `${byName.length} calendars are named ${wanted}. Use a calendar ID from List Calendars.`,
    );
  }
  if (byName[0]) return byName[0];
  throw new Error(`iCloud has no calendar named ${wanted}. Use a name or ID from List Calendars.`);
}

export function eventIdOf(value: JsonValue) {
  const text = textOf(value)
    .trim()
    .replace(/\.ics$/i, "");
  if (!text) throw new Error("Enter an event ID.");
  if (/[\s/?#\\]/.test(text)) throw new Error(`${text} is not an iCloud event ID.`);
  return text;
}

export function eventUrlOf(calendar: ICloudCalendar, eventId: string) {
  return `${calendar.url}${encodeURIComponent(eventId)}.ics`;
}

export async function readEvent(
  call: DavCall,
  calendar: ICloudCalendar,
  eventId: string,
): Promise<CalendarResource> {
  const response = await sendDav(call, {
    method: "GET",
    url: eventUrlOf(calendar, eventId),
    missing: `the event ${eventId} in ${calendar.name}`,
  });
  return { id: eventId, etag: response.headers.etag ?? null, data: bodyTextOf(response) };
}

export async function queryEvents(
  call: DavCall,
  calendar: ICloudCalendar,
  range: { start: string; end: string },
): Promise<CalendarResource[]> {
  const response = await sendDav(call, {
    method: "REPORT",
    url: calendar.url,
    depth: "1",
    missing: `the calendar ${calendar.name}`,
    body: `${xmlHead}<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><D:getetag/><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range start="${escapeXml(range.start)}" end="${escapeXml(range.end)}"/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>`,
  });
  return entriesOf(response).flatMap((entry) => {
    const data = propOf(entry, "calendar-data")?.text ?? "";
    if (!data.trim()) return [];
    return [
      {
        id: lastSegmentOf(urlOf(entry.href, calendar.url)).replace(/\.ics$/i, ""),
        etag: propOf(entry, "getetag")?.text.trim() || null,
        data,
      },
    ];
  });
}
