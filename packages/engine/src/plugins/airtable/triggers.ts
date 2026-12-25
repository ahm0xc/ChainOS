import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { AirtableCall } from "./api.ts";
import { allOf, fieldReferenceOf, formulaStringOf } from "./input.ts";
import { listRecords, recordOf } from "./records.ts";

type Cursor = { since: string; ids: string[]; until?: string };

type Watch = {
  path: string;
  view: string | null;
  formula: string | null;
  state: JsonValue;
  limit: number;
};

type Found = { time: number; item: { id: string; [key: string]: JsonValue } };

export const maxRecordsScanned = 500;

const secondMs = 1000;
const narrowingBudgetMs = 15_000;
const pollDeadlineMs = 25_000;

function cursorOf(state: JsonValue): Cursor | null {
  if (!isRecord(state) || typeof state.since !== "string") return null;
  const ids = Array.isArray(state.ids) ? state.ids : [];
  return {
    since: state.since,
    ids: ids.filter((id): id is string => typeof id === "string"),
    ...(typeof state.until === "string" ? { until: state.until } : {}),
  };
}

function startCursor(): Cursor {
  return { since: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(), ids: [] };
}

function sinceFormulaOf(time: string, since: string) {
  return `NOT(IS_BEFORE(${time},${formulaStringOf(since)}))`;
}

function isFresh(cursor: Cursor, id: string, time: number) {
  const since = Date.parse(cursor.since);
  return time > since || (time === since && !cursor.ids.includes(id));
}

function resultOf(cursor: Cursor, found: Found[], limit: number): PollResult {
  const taken = found
    .sort((a, b) => a.time - b.time || a.item.id.localeCompare(b.item.id))
    .slice(0, limit);
  const last = taken.at(-1);
  if (!last) return { items: [], state: cursor };
  const atLast = taken.filter(({ time }) => time === last.time).map(({ item }) => item.id);
  const kept = last.time === Date.parse(cursor.since) ? cursor.ids : [];
  return {
    items: taken.map(({ item }) => item),
    state: { since: new Date(last.time).toISOString(), ids: [...kept, ...atLast] },
  };
}

function secondOf(time: number) {
  return Math.floor(time / secondMs) * secondMs;
}

// Records come in no order of creation, so every record in a stretch of time has to be read before the
// oldest are known. A stretch too full to read in one check is cut at a time among its records, and
// the cut is kept in the cursor until that stretch is done.
function narrowerEndOf(cursor: Cursor, records: { createdTime: string }[]) {
  const times = records.map((record) => Date.parse(record.createdTime)).sort((a, b) => a - b);
  const earliest = secondOf(Date.parse(cursor.since)) + secondMs;
  const end = cursor.until ? Date.parse(cursor.until) : secondOf(Date.now()) + secondMs;
  const middle = secondOf(times[Math.floor(times.length / 2)]!);
  return new Date(middle > earliest && middle < end ? middle : earliest).toISOString();
}

export async function pollNewRecords(call: AirtableCall, watch: Watch): Promise<PollResult> {
  const bounded = { ...call, deadline: Date.now() + pollDeadlineMs };
  const read = (cursor: Cursor, options: { max: number; keep?: (item: JsonValue) => boolean }) =>
    listRecords(bounded, watch.path, {
      ...options,
      view: watch.view,
      formula: allOf(
        sinceFormulaOf("CREATED_TIME()", cursor.since),
        cursor.until ? `IS_BEFORE(CREATED_TIME(),${formulaStringOf(cursor.until)})` : null,
        watch.formula,
      ),
    });
  const saved = cursorOf(watch.state);
  if (!saved) {
    const start = startCursor();
    await read(start, { max: 1 });
    return { items: [], state: start };
  }
  const giveUpAt = Date.now() + narrowingBudgetMs;
  let cursor = saved;
  for (;;) {
    const { since, ids, until } = cursor;
    const past = until ? { since: until, ids: [] } : null;
    if (until && Date.parse(until) - Date.parse(since) <= secondMs) {
      // One second holds more than can be read at once, so any record not yet passed on will do.
      const passed = new Set(ids);
      const { records, hasMore } = await read(cursor, {
        max: watch.limit,
        keep: (value) => !passed.has(recordOf(value).id),
      });
      const state = hasMore
        ? { since, ids: [...ids, ...records.map((record) => record.id)], until }
        : past!;
      if (records.length > 0) return { items: records, state };
      cursor = state;
    } else {
      const { records, hasMore } = await read(cursor, { max: maxRecordsScanned });
      if (hasMore) {
        cursor = { since, ids, until: narrowerEndOf(cursor, records) };
      } else {
        const found = records.flatMap((record) => {
          const time = Date.parse(record.createdTime);
          return isFresh(cursor, record.id, time) ? [{ time, item: record }] : [];
        });
        const result = resultOf(cursor, found, watch.limit);
        if (!past) return result;
        if (found.length > watch.limit) {
          return { items: result.items, state: { ...(result.state as Cursor), until: past.since } };
        }
        if (found.length > 0) return { items: result.items, state: past };
        cursor = past;
      }
    }
    if (Date.now() >= giveUpAt) return { items: [], state: cursor };
  }
}

function modifiedTimeOf(value: JsonValue | undefined, field: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    throw new Error(
      `${field} did not hold a date and time. Use a Last modified time field with Include time turned on.`,
    );
  }
  return Date.parse(value);
}

export async function pollUpdatedRecords(
  call: AirtableCall,
  watch: Watch & { field: string },
): Promise<PollResult> {
  const saved = cursorOf(watch.state);
  const cursor = saved ?? startCursor();
  const reference = fieldReferenceOf(watch.field);
  const found: Found[] = [];
  await listRecords({ ...call, deadline: Date.now() + pollDeadlineMs }, watch.path, {
    max: saved ? Math.min(watch.limit, maxListResults) : 1,
    view: watch.view,
    formula: allOf(reference, sinceFormulaOf(reference, cursor.since), watch.formula),
    sort: [{ field: watch.field, direction: "asc" }],
    keep: (value) => {
      if (!saved) return true;
      const record = recordOf(value);
      const modifiedAt = record.fields[watch.field];
      const time = modifiedTimeOf(modifiedAt, watch.field);
      if (!isFresh(cursor, record.id, time)) return false;
      found.push({ time, item: { ...record, modifiedAt: modifiedAt as string } });
      return true;
    },
  });
  if (!saved) return { items: [], state: cursor };
  return resultOf(cursor, found, watch.limit);
}
