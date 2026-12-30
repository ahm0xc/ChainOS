import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { isFresh, timeCursorOf, timedResultOf } from "../time-cursor.ts";
import type { TimeCursor, Timed } from "../time-cursor.ts";
import { callOutlook } from "./api.ts";
import type { OutlookCall } from "./api.ts";
import { attachmentExpand, emailOf, emailSelect, summaryOf, summarySelect } from "./message.ts";

export type NewEmailWatch = {
  folderId: string;
  from: string;
  subject: string;
  status: "any" | "unread";
  content: "full" | "headers";
  format: "text" | "html";
  state: JsonValue;
  limit: number;
};

type Call = Omit<OutlookCall, "request" | "scope" | "service" | "allowMissing">;

const maxPageSize = 50;
const maxPages = 20;
const graphOrigin = "https://graph.microsoft.com/";
const epoch = "1970-01-01T00:00:00.000Z";

function includes(value: JsonValue | undefined, wanted: string) {
  if (!wanted) return true;
  return typeof value === "string" && value.toLowerCase().includes(wanted.toLowerCase());
}

function matches(item: JsonRecord, watch: NewEmailWatch) {
  if (item.isDraft === true) return false;
  if (watch.status === "unread" && item.isRead === true) return false;
  return includes(item.from, watch.from) && includes(item.subject, watch.subject);
}

type Page = { query: Record<string, string> } | { url: string };

async function readPage(call: Call, watch: NewEmailWatch, page: Page, isFull: boolean) {
  const listed = await callOutlook({
    ...call,
    scope: "Mail.Read",
    request: {
      ...("url" in page
        ? { url: page.url }
        : {
            path: `/mailFolders/${encodeURIComponent(watch.folderId)}/messages`,
            query: {
              ...page.query,
              $select: isFull ? emailSelect : summarySelect,
              ...(isFull ? { $expand: attachmentExpand } : {}),
            },
          }),
      ...(isFull ? { headers: { Prefer: `outlook.body-content-type="${watch.format}"` } } : {}),
    },
  });
  const record = isRecord(listed) ? listed : {};
  const next = record["@odata.nextLink"];
  return {
    messages: Array.isArray(record.value) ? record.value : [],
    next: typeof next === "string" && next.startsWith(graphOrigin) ? next : null,
  };
}

function timedOf(messages: JsonValue[], watch: NewEmailWatch, isFull: boolean) {
  return messages.flatMap((message): Timed[] => {
    const item = isFull ? emailOf(message) : summaryOf(message);
    const time = Date.parse(typeof item.receivedAt === "string" ? item.receivedAt : "");
    return typeof item.id === "string" && !Number.isNaN(time)
      ? [{ id: item.id, time, item, silent: !matches(item, watch) }]
      : [];
  });
}

// Outlook keeps times to the second, so many emails can share one. A page that holds nothing the
// cursor has not seen is followed by the next, or the cursor would stay on that second for good.
async function readSince(
  call: Call,
  watch: NewEmailWatch,
  cursor: TimeCursor,
  top: number,
  isFull: boolean,
) {
  const found: Timed[] = [];
  let page: Page = {
    query: {
      $filter: `receivedDateTime ge ${cursor.since}`,
      $orderby: "receivedDateTime asc",
      $top: String(top),
    },
  };
  for (let count = 0; count < maxPages; count++) {
    const { messages, next } = await readPage(call, watch, page, isFull);
    const timed = timedOf(messages, watch, isFull);
    found.push(...timed);
    if (!next || timed.some(({ id, time }) => isFresh(cursor, id, time))) break;
    page = { url: next };
  }
  return found;
}

// The filters are applied here and not by Outlook, because Graph takes only some filters together
// with a sort. An email that does not match still moves the cursor, so it is read once.
// The first check starts from the newest email in the folder instead of the clock, which keeps a
// clock that differs from Microsoft's out of it, and counts every email of that second as seen.
export async function pollNewEmail(call: Call, watch: NewEmailWatch): Promise<PollResult> {
  const cursor = timeCursorOf(watch.state);
  if (!cursor) {
    const first = await readPage(
      call,
      watch,
      { query: { $orderby: "receivedDateTime desc", $top: "1" } },
      false,
    );
    const [newest] = timedOf(first.messages, watch, false);
    if (!newest) return { items: [], state: { since: epoch, ids: [] } };
    const since = new Date(newest.time).toISOString();
    const ids: string[] = [];
    let page: Page = {
      query: {
        $filter: `receivedDateTime ge ${since}`,
        $orderby: "receivedDateTime asc",
        $top: String(maxPageSize),
      },
    };
    for (let count = 0; count < maxPages; count++) {
      const { messages, next } = await readPage(call, watch, page, false);
      const timed = timedOf(messages, watch, false);
      ids.push(...timed.filter(({ time }) => time === newest.time).map(({ id }) => id));
      if (!next || timed.some(({ time }) => time > newest.time)) break;
      page = { url: next };
    }
    return { items: [], state: { since, ids: ids.length > 0 ? ids : [newest.id] } };
  }
  const isFull = watch.content === "full";
  const top = Math.min(maxPageSize, watch.limit + cursor.ids.length);
  return timedResultOf(cursor, await readSince(call, watch, cursor, top, isFull), watch.limit);
}
