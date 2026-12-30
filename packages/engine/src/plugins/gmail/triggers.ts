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
const firstCheckSize = 50;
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
  return { ids, isComplete: pageToken === null };
}

// The emails that share the newest timestamp all count as seen, or the ones not named here would
// start a run on the second check although they were there before the first.
async function newestOf(call: Call, watch: NewEmailWatch) {
  const { ids } = await listIds(call, watch, watch.query, firstCheckSize, 1);
  const read: { id: string; time: number }[] = [];
  for (let start = 0; start < ids.length; start += readBatchSize) {
    const batch = ids.slice(start, start + readBatchSize);
    const messages = await Promise.all(batch.map((id) => readMessage(call, id, "minimal")));
    batch.forEach((id, index) => {
      const time = receivedAtOf(messages[index] ?? null);
      if (time !== null) read.push({ id, time });
    });
    const newest = Math.max(...read.map(({ time }) => time));
    if (read.some(({ time }) => time < newest)) break;
  }
  const newest = Math.max(...read.map(({ time }) => time));
  return read.length > 0
    ? {
        since: new Date(newest).toISOString(),
        ids: read.filter(({ time }) => time === newest).map(({ id }) => id),
      }
    : { since: new Date(0).toISOString(), ids: [] };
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
// The oldest waiting emails are on the last page, so a list that is cut off before it would skip them
// without a trace. That check fails instead.
export async function pollNewEmail(call: Call, watch: NewEmailWatch): Promise<PollResult> {
  const cursor = timeCursorOf(watch.state);
  if (!cursor) return { items: [], state: await newestOf(call, watch) };
  const since = Date.parse(cursor.since);
  const after = since > 0 ? `after:${Math.floor(since / 1000) - 1}` : "";
  const query = [watch.query, after].filter(Boolean).join(" ");
  const listed = await listIds(call, watch, query, listPageSize, maxListPages);
  if (!listed.isComplete) {
    throw new Error(
      `More than ${listPageSize * maxListPages} emails are waiting for this trigger, which is more than it can go through. Narrow its Labels, From or Search and publish again. It then starts from that moment.`,
    );
  }
  const ids = listed.ids.reverse().filter((id) => !cursor.ids.includes(id));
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
