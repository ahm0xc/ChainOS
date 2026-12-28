import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

export type Entry = { position: number; row: JsonRecord; isBlank: boolean };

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
