import type { JsonValue } from "../../graph.ts";
import { sleep } from "../../sleep.ts";
import {
  apiBase,
  callAirtable,
  isRecord,
  listAll,
  listIn,
  paceMs,
  pageSize,
  stringOf,
} from "./api.ts";
import type { AirtableCall, JsonRecord } from "./api.ts";

export const writeBatchSize = 10;

const missing = "that base, table or record";

export type ListOptions = {
  max: number;
  view?: string | null;
  formula?: string | null;
  sort?: { field: string; direction: string }[];
  fields?: string[];
  keep?: (item: JsonValue) => boolean;
};

export function recordOf(value: JsonValue) {
  const record = isRecord(value) ? value : {};
  return {
    id: stringOf(record.id) ?? "",
    createdTime: stringOf(record.createdTime) ?? "",
    fields: isRecord(record.fields) ? record.fields : {},
  };
}

export async function listRecords(call: AirtableCall, path: string, options: ListOptions) {
  const { items, hasMore } = await listAll(
    call,
    {
      method: "POST",
      url: `${apiBase}${path}/listRecords`,
      missing: "that base, table or view",
      readOnly: true,
      json: {
        pageSize: Math.min(pageSize, options.max),
        ...(options.view ? { view: options.view } : {}),
        ...(options.formula ? { filterByFormula: options.formula } : {}),
        ...(options.sort?.length ? { sort: options.sort } : {}),
        ...(options.fields?.length ? { fields: options.fields } : {}),
      },
    },
    { key: "records", max: options.max, keep: options.keep },
  );
  return { records: items.map(recordOf), hasMore };
}

export async function getRecord(call: AirtableCall, path: string, id: string) {
  return recordOf(
    await callAirtable(call, { url: `${apiBase}${path}/${id}`, missing: "that record" }),
  );
}

async function inBatches<T>(
  call: AirtableCall,
  items: T[],
  done: string,
  send: (batch: T[]) => Promise<void>,
) {
  for (let start = 0; start < items.length; start += writeBatchSize) {
    if (start > 0) await sleep(paceMs, call.signal);
    try {
      await send(items.slice(start, start + writeBatchSize));
    } catch (error) {
      if (start === 0 || !(error instanceof Error)) throw error;
      throw new Error(
        `${error.message} ${start} of ${items.length} records were already ${done} before this.`,
      );
    }
  }
}

export async function writeRecords(
  call: AirtableCall,
  path: string,
  method: "POST" | "PATCH",
  records: JsonRecord[],
  options: JsonRecord,
) {
  const written: ReturnType<typeof recordOf>[] = [];
  const createdRecords: JsonValue[] = [];
  const updatedRecords: JsonValue[] = [];
  await inBatches(call, records, "saved", async (batch) => {
    const body = await callAirtable(call, {
      method,
      url: `${apiBase}${path}`,
      missing,
      json: { ...options, records: batch },
    });
    written.push(...listIn(body, "records").map(recordOf));
    createdRecords.push(...listIn(body, "createdRecords"));
    updatedRecords.push(...listIn(body, "updatedRecords"));
  });
  return { records: written, createdRecords, updatedRecords };
}

export async function deleteRecords(call: AirtableCall, path: string, ids: string[]) {
  const deletedIds: string[] = [];
  await inBatches(call, ids, "deleted", async (batch) => {
    const query = new URLSearchParams(batch.map((id): [string, string] => ["records[]", id]));
    const body = await callAirtable(call, {
      method: "DELETE",
      url: `${apiBase}${path}?${query}`,
      missing,
    });
    for (const item of listIn(body, "records")) {
      const id = isRecord(item) && item.deleted === true ? stringOf(item.id) : null;
      if (id) deletedIds.push(id);
    }
  });
  return deletedIds;
}
