import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import { isFresh, timeCursorOf, timedResultOf } from "../time-cursor.ts";
import type { TimeCursor, Timed } from "../time-cursor.ts";
import { callDrive } from "./api.ts";
import type { DriveCall } from "./api.ts";
import { fileFields, folderMimeType, stringOf, summaryOf } from "./files.ts";

export type FileKind = "files" | "folders" | "any";

export type FileWatch = {
  field: "createdTime" | "modifiedTime";
  kind: FileKind;
  folder: string | null;
  fileId: string | null;
  state: JsonValue;
  limit: number;
};

const maxPageSize = 100;
const maxPages = 20;

const kindConditions: Record<FileKind, string[]> = {
  files: [`mimeType != '${folderMimeType}'`],
  folders: [`mimeType = '${folderMimeType}'`],
  any: [],
};

function timedOf(files: JsonValue[], watch: FileWatch) {
  return files.flatMap((file): Timed[] => {
    const item = summaryOf(file);
    const id = stringOf(item.id);
    const time = Date.parse(stringOf(item[watch.field]) ?? "");
    return id && !Number.isNaN(time) && item.trashed !== true ? [{ id, time, item }] : [];
  });
}

// Many files can share one timestamp. A page that holds nothing the cursor has not seen is followed
// by the next, or the cursor would stay on that timestamp for good.
async function readFiles(call: Omit<DriveCall, "request">, watch: FileWatch, cursor: TimeCursor) {
  if (watch.fileId) {
    const file = await callDrive({
      ...call,
      request: {
        path: `/files/${watch.fileId}`,
        query: { supportsAllDrives: "true", fields: fileFields },
      },
    });
    return timedOf([file], watch);
  }
  const conditions = [
    ...kindConditions[watch.kind],
    "trashed = false",
    `${watch.field} >= '${cursor.since}'`,
    ...(watch.folder ? [`'${watch.folder}' in parents`] : []),
  ];
  const files: Timed[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < maxPages; page++) {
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
          fields: `nextPageToken,files(${fileFields})`,
          ...(pageToken ? { pageToken } : {}),
        },
      },
    });
    const record = isRecord(listed) ? listed : {};
    const timed = timedOf(Array.isArray(record.files) ? record.files : [], watch);
    files.push(...timed);
    pageToken = stringOf(record.nextPageToken);
    if (!pageToken || timed.some(({ id, time }) => isFresh(cursor, id, time))) break;
  }
  return files;
}

export async function pollFiles(
  call: Omit<DriveCall, "request">,
  watch: FileWatch,
): Promise<PollResult> {
  const saved = timeCursorOf(watch.state);
  const cursor = saved ?? { since: new Date().toISOString(), ids: [] };
  const files = await readFiles(call, { ...watch, limit: saved ? watch.limit : 1 }, cursor);
  if (!saved) return { items: [], state: cursor };
  return timedResultOf(cursor, files, watch.limit);
}
