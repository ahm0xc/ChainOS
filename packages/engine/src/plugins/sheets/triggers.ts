import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { rowNumberKey, textIn, valueIn } from "./sheet.ts";

// compared is what New or Updated Row hashes in place of row, when the two differ.
export type Entry = { position: number; row: JsonRecord; isBlank: boolean; compared?: JsonRecord };

function seenOf(state: JsonValue) {
  return isRecord(state) && typeof state.lastRow === "number" ? state.lastRow : null;
}

// The state is the place of the last row that was handed out. A sheet that got shorter moves it
// back, so rows added after a delete are still new.
export function pollRows(state: JsonValue, entries: Entry[], limit: number): PollResult {
  const filled = entries.filter((entry) => !entry.isBlank);
  const last = filled.at(-1)?.position ?? 0;
  const seen = seenOf(state);
  if (seen === null) return { items: [], state: { lastRow: last } };
  const fresh = filled.filter((entry) => entry.position > seen).slice(0, limit);
  const taken = fresh.at(-1);
  return {
    items: fresh.map((entry) => entry.row),
    state: { lastRow: taken ? taken.position : Math.min(seen, last) },
  };
}

type Mark = { row: string; watched: string };

export const maxWatchedRows = 10_000;

// cyrb53, a 53-bit string hash. The state keeps one per row, so it has to be short.
function hashOf(text: string) {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}

// A row is hashed by column name without its empty cells, so adding an empty column or moving a
// column leaves every row as it was.
function markOf(entry: Entry, watch: string[]): Mark | null {
  if (entry.isBlank) return null;
  const compared = entry.compared ?? entry.row;
  const cells = Object.entries(compared)
    .filter(([key, value]) => key !== rowNumberKey && textIn(value) !== "")
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    row: hashOf(JSON.stringify(cells)),
    watched:
      watch.length > 0
        ? hashOf(JSON.stringify(watch.map((column) => textIn(valueIn(compared, column)))))
        : "",
  };
}

function marksOf(state: JsonValue): (Mark | null)[] | null {
  if (!isRecord(state) || !Array.isArray(state.rows)) return null;
  return state.rows.map((value) => {
    if (typeof value !== "string" || !value) return null;
    const [row = "", watched = ""] = value.split(".");
    return { row, watched };
  });
}

function countsOf(marks: (Mark | null)[]) {
  const counts = new Map<string, number>();
  for (const mark of marks) {
    if (mark) counts.set(mark.row, (counts.get(mark.row) ?? 0) + 1);
  }
  return counts;
}

function extraIn(counts: Map<string, number>, other: Map<string, number>) {
  const extra = new Map<string, number>();
  for (const [hash, count] of counts) {
    const more = count - (other.get(hash) ?? 0);
    if (more > 0) extra.set(hash, more);
  }
  return extra;
}

function take(counts: Map<string, number>, hash: string) {
  const left = counts.get(hash) ?? 0;
  if (left > 0) counts.set(hash, left - 1);
  return left > 0;
}

// The state is a hash of every row, in sheet order. A row is new or updated when the sheet now holds
// more rows with its content than it did, so sorting the sheet, or inserting or deleting a row above,
// does not make the rows that only moved look changed. With columns to watch, a row that was edited
// in place, meaning the row that used to be there is gone from the sheet, only counts when one of
// those columns changed. Rows past the limit are stored as empty, which makes them new again on the
// next check. Rows are hashed by column name, so when a name that was there is gone, after a rename
// or a deleted column, every row would look changed. That check starts over and hands out nothing.
export function pollChangedRows(
  state: JsonValue,
  entries: Entry[],
  { headers, watch, limit }: { headers: string[]; watch: string[]; limit: number },
): PollResult {
  if (entries.length > maxWatchedRows) {
    throw new Error(
      `This sheet has ${entries.length} rows, and New or Updated Row can watch at most ${maxWatchedRows}.`,
    );
  }
  const marks = entries.map((entry) => markOf(entry, watch));
  const names = [...new Set(headers.filter(Boolean).map(hashOf))].sort();
  const stateOf = (list: (Mark | null)[]) => ({
    headers: names,
    rows: list.map((mark) =>
      mark ? (watch.length > 0 ? `${mark.row}.${mark.watched}` : mark.row) : "",
    ),
  });
  const saved = marksOf(state);
  const savedNames = isRecord(state) && Array.isArray(state.headers) ? state.headers : [];
  const isRenamed = savedNames.some((name) => typeof name === "string" && !names.includes(name));
  if (!saved || isRenamed) return { items: [], state: stateOf(marks) };
  const added = extraIn(countsOf(marks), countsOf(saved));
  const gone = extraIn(countsOf(saved), countsOf(marks));
  const changed: number[] = [];
  for (let index = marks.length - 1; index >= 0; index--) {
    const mark = marks[index];
    if (!mark || !take(added, mark.row)) continue;
    const previous = saved[index];
    const wasEdited = previous ? take(gone, previous.row) : false;
    if (wasEdited && watch.length > 0 && previous?.watched === mark.watched) continue;
    changed.push(index);
  }
  changed.reverse();
  const held = new Set(changed.slice(limit));
  return {
    items: changed.slice(0, limit).flatMap((index) => entries[index]?.row ?? []),
    state: stateOf(marks.map((mark, index) => (held.has(index) ? null : mark))),
  };
}
