import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import { timeCursorOf, timedResultOf } from "../time-cursor.ts";
import type { Timed } from "../time-cursor.ts";
import { callGmail } from "./api.ts";
import type { GmailCall } from "./api.ts";
import { emailOf, receivedAtOf, summaryHeaders, summaryOf } from "./message.ts";

export type NewEmailWatch = {
  labelIds: string[];
  query: string;
  content: "full" | "headers";
  state: JsonValue;
  limit: number;
};

type Call = Omit<GmailCall, "request" | "scope">;

type Format = "full" | "metadata" | "minimal";

const scope = "gmail.readonly";
const listPageSize = 500;
const maxListPages = 10;
const readBatchSize = 5;
const hiddenLabels = ["SPAM", "TRASH"];

async function listIds(
  call: Call,
  watch: NewEmailWatch,
  query: string,
  pageSize: number,
  maxPages: number,
) {
  const ids: string[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const listed = await callGmail({
      ...call,
      scope,
      request: {
        path: "/messages",
        query: {
          maxResults: String(pageSize),
          ...(query ? { q: query } : {}),
          ...(watch.labelIds.length > 0 ? { labelIds: watch.labelIds } : {}),
          ...(watch.labelIds.some((id) => hiddenLabels.includes(id))
            ? { includeSpamTrash: "true" }
            : {}),
          ...(pageToken ? { pageToken } : {}),
        },
      },
    });
    const record = isRecord(listed) ? listed : {};
    for (const item of Array.isArray(record.messages) ? record.messages : []) {
      if (isRecord(item) && typeof item.id === "string") ids.push(item.id);
    }
    pageToken = typeof record.nextPageToken === "string" ? record.nextPageToken : null;
    if (!pageToken) break;
  }
  return ids;
}

function readMessage(call: Call, id: string, format: Format) {
  return callGmail({
    ...call,
    scope,
    request: {
      path: `/messages/${id}`,
      query: format === "metadata" ? { format, metadataHeaders: summaryHeaders } : { format },
    },
  });
}

function itemOf(message: JsonValue, content: NewEmailWatch["content"]) {
  return content === "full"
    ? emailOf(message)
    : { ...summaryOf(message), receivedAt: receivedAtOf(message) };
}

// Gmail lists the newest email first and only by id, so a check lists everything after the cursor and
// reads it from the oldest end. The search can only be cut off at a whole second, so it starts a
// little early and the cursor drops what was already handed out. The first check starts from the
// newest matching email instead of the clock, which keeps a clock that differs from Google's out of it.
export async function pollNewEmail(call: Call, watch: NewEmailWatch): Promise<PollResult> {
  const cursor = timeCursorOf(watch.state);
  if (!cursor) {
    const [newest] = await listIds(call, watch, watch.query, 1, 1);
    const time = newest ? receivedAtOf(await readMessage(call, newest, "minimal")) : null;
    return {
      items: [],
      state:
        newest && time !== null
          ? { since: new Date(time).toISOString(), ids: [newest] }
          : { since: new Date(0).toISOString(), ids: [] },
    };
  }
  const since = Date.parse(cursor.since);
  const after = since > 0 ? `after:${Math.floor(since / 1000) - 1}` : "";
  const query = [watch.query, after].filter(Boolean).join(" ");
  const listed = await listIds(call, watch, query, listPageSize, maxListPages);
  const ids = listed.reverse().filter((id) => !cursor.ids.includes(id));
  const format = watch.content === "full" ? "full" : "metadata";
  const found: Timed[] = [];
  for (let start = 0; start < ids.length && found.length < watch.limit; start += readBatchSize) {
    const batch = await Promise.all(
      ids.slice(start, start + readBatchSize).map((id) => readMessage(call, id, format)),
    );
    batch.forEach((message, index) => {
      const id = ids[start + index];
      const time = receivedAtOf(message);
      if (id && time !== null && time >= since) {
        found.push({ id, time, item: itemOf(message, watch.content) });
      }
    });
  }
  return timedResultOf(cursor, found, watch.limit);
}
