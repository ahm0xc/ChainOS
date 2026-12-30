import type { JsonValue } from "../graph.ts";
import type { PollResult } from "./contract.ts";

export type TimeCursor = { since: string; ids: string[] };

// A silent entry moves the cursor past itself without starting a run or counting towards the limit.
export type Timed = { id: string; time: number; item: JsonValue; silent?: boolean };

export function timeCursorOf(state: JsonValue): TimeCursor | null {
  if (typeof state !== "object" || state === null || Array.isArray(state)) return null;
  if (typeof state.since !== "string") return null;
  const ids = Array.isArray(state.ids) ? state.ids : [];
  return { since: state.since, ids: ids.filter((id): id is string => typeof id === "string") };
}

export function isFresh(cursor: TimeCursor, id: string, time: number) {
  const since = Date.parse(cursor.since);
  return time > since || (time === since && !cursor.ids.includes(id));
}

// The state is the time of the last item handed out, with the ids of every item handed out at that
// exact time. Items that share a timestamp are then neither repeated nor skipped.
export function timedResultOf(cursor: TimeCursor, found: Timed[], limit: number): PollResult {
  const fresh = found
    .filter(({ id, time }) => isFresh(cursor, id, time))
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  const taken: Timed[] = [];
  let loud = 0;
  for (const entry of fresh) {
    if (!entry.silent && loud === limit) break;
    if (!entry.silent) loud++;
    taken.push(entry);
  }
  const last = taken.at(-1);
  if (!last) return { items: [], state: cursor };
  const atLast = taken.filter(({ time }) => time === last.time).map(({ id }) => id);
  const kept = last.time === Date.parse(cursor.since) ? cursor.ids : [];
  return {
    items: taken.filter(({ silent }) => !silent).map(({ item }) => item),
    state: { since: new Date(last.time).toISOString(), ids: [...kept, ...atLast] },
  };
}
