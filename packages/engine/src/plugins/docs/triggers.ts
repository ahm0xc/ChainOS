import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { callDrive } from "../drive/api.ts";
import type { DriveCall } from "../drive/api.ts";
import { isRecord } from "../google/api.ts";
import { timeCursorOf, timedResultOf } from "../time-cursor.ts";
import type { TimeCursor, Timed } from "../time-cursor.ts";
import { documentMimeType } from "./api.ts";
import { driveDocumentOf, stringOf } from "./shape.ts";

type Watch = {
  field: "createdTime" | "modifiedTime";
  folder: string | null;
  documentId: string | null;
  state: JsonValue;
  limit: number;
};

export const documentFields =
  "id,name,mimeType,createdTime,modifiedTime,webViewLink,owners(emailAddress),lastModifyingUser(displayName,emailAddress)";

const maxPageSize = 100;

async function readDocuments(call: Omit<DriveCall, "request">, watch: Watch, cursor: TimeCursor) {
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
  const saved = timeCursorOf(watch.state);
  const cursor = saved ?? { since: new Date().toISOString(), ids: [] };
  const files = await readDocuments(call, { ...watch, limit: saved ? watch.limit : 1 }, cursor);
  if (!saved) return { items: [], state: cursor };
  const found = files.flatMap((file): Timed[] => {
    const item = driveDocumentOf(file);
    const id = stringOf(item.documentId);
    const time = Date.parse(stringOf(item[watch.field]) ?? "");
    return id && !Number.isNaN(time) ? [{ id, time, item }] : [];
  });
  return timedResultOf(cursor, found, watch.limit);
}
