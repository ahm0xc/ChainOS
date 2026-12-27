import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { callDrive } from "../drive/api.ts";
import type { DriveCall } from "../drive/api.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { documentMimeType } from "./api.ts";
import { driveDocumentOf, stringOf } from "./shape.ts";

type Cursor = { since: string; ids: string[] };

type Watch = {
  field: "createdTime" | "modifiedTime";
  folder: string | null;
  documentId: string | null;
  state: JsonValue;
  limit: number;
};

type Found = { time: number; item: JsonRecord & { documentId: string } };

export const documentFields =
  "id,name,mimeType,createdTime,modifiedTime,webViewLink,owners(emailAddress),lastModifyingUser(displayName,emailAddress)";

const maxPageSize = 100;

function cursorOf(state: JsonValue): Cursor | null {
  if (!isRecord(state) || typeof state.since !== "string") return null;
  const ids = Array.isArray(state.ids) ? state.ids : [];
  return { since: state.since, ids: ids.filter((id): id is string => typeof id === "string") };
}

function isFresh(cursor: Cursor, id: string, time: number) {
  const since = Date.parse(cursor.since);
  return time > since || (time === since && !cursor.ids.includes(id));
}

function resultOf(cursor: Cursor, found: Found[], limit: number): PollResult {
  const taken = found
    .sort((a, b) => a.time - b.time || a.item.documentId.localeCompare(b.item.documentId))
    .slice(0, limit);
  const last = taken.at(-1);
  if (!last) return { items: [], state: cursor };
  const atLast = taken.filter(({ time }) => time === last.time).map(({ item }) => item.documentId);
  const kept = last.time === Date.parse(cursor.since) ? cursor.ids : [];
  return {
    items: taken.map(({ item }) => item),
    state: { since: new Date(last.time).toISOString(), ids: [...kept, ...atLast] },
  };
}

async function readDocuments(call: Omit<DriveCall, "request">, watch: Watch, cursor: Cursor) {
  if (watch.documentId) {
    const file = await callDrive({
      ...call,
      request: {
        path: `/files/${watch.documentId}`,
        query: { supportsAllDrives: "true", fields: documentFields },
      },
    });
    return [file];
  }
  const conditions = [
    `mimeType = '${documentMimeType}'`,
    "trashed = false",
    `${watch.field} >= '${cursor.since}'`,
    ...(watch.folder ? [`'${watch.folder}' in parents`] : []),
  ];
  const listed = await callDrive({
    ...call,
    request: {
      path: "/files",
      query: {
        q: conditions.join(" and "),
        orderBy: watch.field,
        pageSize: String(Math.min(maxPageSize, watch.limit + cursor.ids.length)),
        corpora: "allDrives",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        fields: `files(${documentFields})`,
      },
    },
  });
  return isRecord(listed) && Array.isArray(listed.files) ? listed.files : [];
}

export async function pollDocuments(
  call: Omit<DriveCall, "request">,
  watch: Watch,
): Promise<PollResult> {
  const saved = cursorOf(watch.state);
  const cursor = saved ?? { since: new Date().toISOString(), ids: [] };
  const files = await readDocuments(call, { ...watch, limit: saved ? watch.limit : 1 }, cursor);
  if (!saved) return { items: [], state: cursor };
  const found = files.flatMap((file): Found[] => {
    const item = driveDocumentOf(file);
    const documentId = stringOf(item.documentId);
    const time = Date.parse(stringOf(item[watch.field]) ?? "");
    if (!documentId || Number.isNaN(time) || !isFresh(cursor, documentId, time)) return [];
    return [{ time, item: { ...item, documentId } }];
  });
  return resultOf(cursor, found, watch.limit);
}
