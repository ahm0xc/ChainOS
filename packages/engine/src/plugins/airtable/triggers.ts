import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { AirtableCall } from "./api.ts";
import { allOf, fieldReferenceOf, formulaStringOf } from "./input.ts";
import { listRecords, recordOf } from "./records.ts";

type Cursor = { since: string; ids: string[] };

type Watch = {
  path: string;
  view: string | null;
  formula: string | null;
  state: JsonValue;
  limit: number;
};

type Found = { time: number; item: { id: string; [key: string]: JsonValue } };

function cursorOf(state: JsonValue): Cursor | null {
  if (!isRecord(state) || typeof state.since !== "string") return null;
  const ids = Array.isArray(state.ids) ? state.ids : [];
  return { since: state.since, ids: ids.filter((id): id is string => typeof id === "string") };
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

export async function pollNewRecords(call: AirtableCall, watch: Watch): Promise<PollResult> {
  const saved = cursorOf(watch.state);
  const cursor = saved ?? startCursor();
  const { records } = await listRecords(call, watch.path, {
    max: saved ? Number.POSITIVE_INFINITY : 1,
    view: watch.view,
    formula: allOf(sinceFormulaOf("CREATED_TIME()", cursor.since), watch.formula),
  });
  if (!saved) return { items: [], state: cursor };
  const found = records.flatMap((record) => {
    const time = Date.parse(record.createdTime);
    return isFresh(cursor, record.id, time) ? [{ time, item: record }] : [];
  });
  return resultOf(cursor, found, watch.limit);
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
  await listRecords(call, watch.path, {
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
