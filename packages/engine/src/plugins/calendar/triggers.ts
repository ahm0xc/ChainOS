import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord, statusOf } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { timeCursorOf, timedResultOf } from "../time-cursor.ts";
import type { Timed } from "../time-cursor.ts";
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

function timedOf(events: JsonRecord[], field: "created" | "updated"): Timed[] {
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

function firedOf(state: JsonValue) {
  const fired = recordOf(recordOf(state).fired);
  return isRecord(state) && isRecord(state.fired)
    ? Object.entries(fired).flatMap(([key, start]): [string, number][] =>
        typeof start === "number" ? [[key, start]] : [],
      )
    : null;
}

// Every check reads the whole stretch from an hour ago up to the chosen number of minutes ahead, and
// the state is the set of starts that already began a run, dropped once they are an hour old. A
// cursor would not do, because an event can be created or moved in behind one. An event that moves
// to another time has a new start, so it begins a run again.
export async function pollStartingEvents(
  call: CalendarCall,
  watch: StartWatch,
): Promise<PollResult> {
  const fired = firedOf(watch.state);
  const now = Date.now();
  const from = now - lateStartMs;
  const events = await readEvents(
    call,
    watch,
    {
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(now + watch.minutesBefore * 60_000).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: String(pageSize),
    },
    () => false,
  );
  const due = events.flatMap((event) => {
    const id = stringOf(event.id);
    const start = Date.parse(stringOf(event.start) ?? "");
    const isDue = id && event.allDay !== true && event.status !== "cancelled" && start >= from;
    return isDue ? [{ key: `${id}@${start}`, start, event }] : [];
  });
  if (!fired) {
    return {
      items: [],
      state: { fired: Object.fromEntries(due.map((item) => [item.key, item.start])) },
    };
  }
  const kept = fired.filter(([, start]) => start >= from);
  const known = new Set(kept.map(([key]) => key));
  const taken = due.filter((item) => !known.has(item.key)).slice(0, watch.limit);
  return {
    items: taken.map((item) => item.event),
    state: {
      fired: Object.fromEntries([...kept, ...taken.map((item) => [item.key, item.start])]),
    },
  };
}
