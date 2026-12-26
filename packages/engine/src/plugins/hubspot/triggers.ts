import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import {
  callHubspot,
  hubIdOf,
  isRecord,
  listOf,
  recordOf,
  searchPageSize,
  stringOf,
} from "./api.ts";
import type { HubspotCall } from "./api.ts";
import type { ObjectSpec } from "./objects.ts";
import { shapeRecord } from "./shape.ts";

type Cursor = { since: string; ids: string[] };

type Watch = {
  spec: ObjectSpec;
  property: string;
  properties: string[];
  state: JsonValue;
  limit: number;
};

type Found = { time: number; id: string; record: JsonValue };

// HubSpot's search lags a few seconds behind a change, and not in order. Records younger than
// this are left for the next check so that a slow one is not skipped.
const settleMs = 30_000;

const maxPages = 5;

function cursorOf(state: JsonValue): Cursor | null {
  if (!isRecord(state) || typeof state.since !== "string") return null;
  if (Number.isNaN(Date.parse(state.since))) return null;
  return {
    since: state.since,
    ids: listOf(state.ids).filter((id): id is string => typeof id === "string"),
  };
}

function searchOf(watch: Watch, cursor: Cursor, until: number, after: string | null) {
  return {
    filterGroups: [
      {
        filters: [
          {
            propertyName: watch.property,
            operator: "BETWEEN",
            value: String(Date.parse(cursor.since)),
            highValue: String(until),
          },
        ],
      },
    ],
    sorts: [{ propertyName: watch.property, direction: "ASCENDING" }],
    properties: watch.properties,
    limit: searchPageSize,
    ...(after ? { after } : {}),
  };
}

function foundOf(watch: Watch, cursor: Cursor, rows: JsonValue[]): Found[] {
  const since = Date.parse(cursor.since);
  return rows.flatMap((record) => {
    const { id, properties } = recordOf(record);
    const time = Date.parse(stringOf(recordOf(properties)[watch.property]) ?? "");
    if (typeof id !== "string" || Number.isNaN(time)) return [];
    const isFresh = time > since || (time === since && !cursor.ids.includes(id));
    return isFresh ? [{ time, id, record }] : [];
  });
}

export async function pollRecords(call: HubspotCall, watch: Watch): Promise<PollResult> {
  const path = `/crm/v3/objects/${watch.spec.path}/search`;
  const until = Date.now() - settleMs;
  const saved = cursorOf(watch.state);
  if (!saved) {
    const start = { since: new Date(until).toISOString(), ids: [] };
    await callHubspot(call, {
      method: "POST",
      path,
      json: { ...searchOf(watch, start, until, null), limit: 1 },
    });
    return { items: [], state: start };
  }
  if (Date.parse(saved.since) > until) return { items: [], state: saved };
  const found: Found[] = [];
  let after: string | null = null;
  for (let page = 0; page < maxPages && found.length < watch.limit; page++) {
    const body = await callHubspot(call, {
      method: "POST",
      path,
      json: searchOf(watch, saved, until, after),
    });
    const rows = listOf(recordOf(body).results);
    found.push(...foundOf(watch, saved, rows));
    after = stringOf(recordOf(recordOf(recordOf(body).paging).next).after);
    if (!after || rows.length === 0) break;
  }
  const taken = found.slice(0, watch.limit);
  const last = taken.at(-1);
  if (!last) return { items: [], state: saved };
  const atLast = taken.filter(({ time }) => time === last.time).map(({ id }) => id);
  const kept = last.time === Date.parse(saved.since) ? saved.ids : [];
  const hubId = hubIdOf(call.installed);
  return {
    items: taken.map(({ record }) => shapeRecord(record, watch.spec.typeId, hubId)),
    state: { since: new Date(last.time).toISOString(), ids: [...kept, ...atLast] },
  };
}
