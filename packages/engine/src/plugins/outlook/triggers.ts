import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { timeCursorOf, timedResultOf } from "../time-cursor.ts";
import type { Timed } from "../time-cursor.ts";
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

async function readMessages(
  call: Call,
  watch: NewEmailWatch,
  query: Record<string, string>,
  isFull: boolean,
) {
  const listed = await callOutlook({
    ...call,
    scope: "Mail.Read",
    request: {
      path: `/mailFolders/${encodeURIComponent(watch.folderId)}/messages`,
      query: {
        ...query,
        $select: isFull ? emailSelect : summarySelect,
        ...(isFull ? { $expand: attachmentExpand } : {}),
      },
      ...(isFull ? { headers: { Prefer: `outlook.body-content-type="${watch.format}"` } } : {}),
    },
  });
  return isRecord(listed) && Array.isArray(listed.value) ? listed.value : [];
}

// The filters are applied here and not by Outlook, because Graph takes only some filters together
// with a sort. An email that does not match still moves the cursor, so it is read once.
// The first check starts from the newest email in the folder instead of the clock, which keeps a
// clock that differs from Microsoft's out of it.
export async function pollNewEmail(call: Call, watch: NewEmailWatch): Promise<PollResult> {
  const cursor = timeCursorOf(watch.state);
  if (!cursor) {
    const [newest] = await readMessages(
      call,
      watch,
      { $orderby: "receivedDateTime desc", $top: "1" },
      false,
    );
    const item = summaryOf(newest ?? null);
    return {
      items: [],
      state:
        typeof item.id === "string" && typeof item.receivedAt === "string"
          ? { since: new Date(item.receivedAt).toISOString(), ids: [item.id] }
          : { since: epoch, ids: [] },
    };
  }
  const messages = await readMessages(
    call,
    watch,
    {
      $filter: `receivedDateTime ge ${cursor.since}`,
      $orderby: "receivedDateTime asc",
      $top: String(Math.min(maxPageSize, watch.limit + cursor.ids.length)),
    },
    watch.content === "full",
  );
  const found = messages.flatMap((message): Timed[] => {
    const item = watch.content === "full" ? emailOf(message) : summaryOf(message);
    const time = Date.parse(typeof item.receivedAt === "string" ? item.receivedAt : "");
    return typeof item.id === "string" && !Number.isNaN(time)
      ? [{ id: item.id, time, item, silent: !matches(item, watch) }]
      : [];
  });
  return timedResultOf(cursor, found, watch.limit);
}
