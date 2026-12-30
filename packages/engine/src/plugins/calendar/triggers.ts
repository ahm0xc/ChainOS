import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { statusOf } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { timeCursorOf, timedResultOf } from "../time-cursor.ts";
import type { TimeCursor, Timed } from "../time-cursor.ts";
import { callCalendar } from "./api.ts";
import type { CalendarCall } from "./api.ts";
import { eventOf, itemsOf, recordOf, stringOf } from "./shape.ts";

type Watch = {
  calendarId: string;
  query: string | null;
  state: JsonValue;
  limit: number;
};

export type ChangeWatch = Watch & { mode: "new" | "updated" | "cancelled" };

export type StartWatch = Watch & { minutesBefore: number };

const pageSize = 250;
const maxPages = 5;
const idleMarginMs = 24 * 60 * 60_000;
const lateStartMs = 60 * 60_000;

function eventsPath(calendarId: string) {
  return `/calendars/${encodeURIComponent(calendarId)}/events`;
}

async function readEvents(
  call: CalendarCall,
  watch: Watch,
  query: Record<string, string>,
  isEnough: (events: JsonRecord[]) => boolean,
) {
  const events: JsonRecord[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const body = await callCalendar({
      ...call,
      request: {
        path: eventsPath(watch.calendarId),
        query: {
          ...query,
          ...(watch.query !== null ? { q: watch.query } : {}),
          ...(pageToken ? { pageToken } : {}),
        },
      },
    });
    events.push(...itemsOf(body).map(eventOf));
    pageToken = stringOf(recordOf(body).nextPageToken);
    if (!pageToken || isEnough(events)) break;
  }
  return events;
}

function timedOf(events: JsonRecord[], field: "created" | "updated" | "start"): Timed[] {
  return events.flatMap((event) => {
    const id = stringOf(event.id);
    const time = Date.parse(stringOf(event[field]) ?? "");
    return id && !Number.isNaN(time) ? [{ id, time, item: event }] : [];
  });
}

function restartedAt(time: number): PollResult {
  return { items: [], state: { since: new Date(time).toISOString(), ids: [] } };
}

// Google only lists changes by when an event was last updated, and refuses a start that lies weeks
// back. New events are found among those changes by when they were created. A cursor that found
// nothing is moved up to a day ago, so a quiet calendar never leaves it too far behind, and one that
// Google refuses anyway starts over from now.
export async function pollEventChanges(
  call: CalendarCall,
  watch: ChangeWatch,
): Promise<PollResult> {
  const saved = timeCursorOf(watch.state);
  const now = Date.now();
  if (!saved) {
    await readEvents(call, watch, { maxResults: "1" }, () => true);
    return restartedAt(now);
  }
  const isWanted = (event: JsonRecord) =>
    (event.status === "cancelled") === (watch.mode === "cancelled");
  const wanted = watch.limit + saved.ids.length;
  let events: JsonRecord[];
  try {
    events = await readEvents(
      call,
      watch,
      {
        updatedMin: saved.since,
        orderBy: "updated",
        showDeleted: "true",
        maxResults: String(pageSize),
      },
      (list) => watch.mode !== "new" && list.filter(isWanted).length >= wanted,
    );
  } catch (error) {
    if (statusOf(error) === 410) return restartedAt(now);
    throw error;
  }
  const result = timedResultOf(
    saved,
    timedOf(events.filter(isWanted), watch.mode === "new" ? "created" : "updated"),
    watch.limit,
  );
  const floor = now - idleMarginMs;
  return result.items.length === 0 && Date.parse(saved.since) < floor ? restartedAt(floor) : result;
}

// The cursor is the start time of the last event handed out. Each check looks from there up to the
// chosen number of minutes ahead of now, so an event starts one run when it comes within reach.
// Events that should have started more than an hour ago, for instance after an outage, are dropped.
export async function pollStartingEvents(
  call: CalendarCall,
  watch: StartWatch,
): Promise<PollResult> {
  const saved = timeCursorOf(watch.state);
  const now = Date.now();
  const horizon = now + watch.minutesBefore * 60_000;
  if (!saved) {
    await readEvents(call, watch, { maxResults: "1" }, () => true);
    return restartedAt(horizon);
  }
  const from = Math.max(Date.parse(saved.since), now - lateStartMs);
  const cursor: TimeCursor =
    from > Date.parse(saved.since) ? { since: new Date(from).toISOString(), ids: [] } : saved;
  if (horizon <= from) return { items: [], state: cursor };
  const isUpcoming = (event: JsonRecord) =>
    event.allDay !== true &&
    event.status !== "cancelled" &&
    Date.parse(stringOf(event.start) ?? "") >= from;
  const events = await readEvents(
    call,
    watch,
    {
      timeMin: cursor.since,
      timeMax: new Date(horizon).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: String(pageSize),
    },
    (list) => list.filter(isUpcoming).length >= watch.limit + cursor.ids.length,
  );
  return timedResultOf(cursor, timedOf(events.filter(isUpcoming), "start"), watch.limit);
}
