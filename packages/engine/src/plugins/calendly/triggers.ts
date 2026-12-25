import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import {
  accountOf,
  apiBase,
  isRecord,
  listAll,
  maxListResults,
  recordOf,
  stringOf,
} from "./api.ts";
import type { CalendlyCall } from "./api.ts";
import { eventTypeIdOf, isBlank } from "./input.ts";
import { idFromUri, meetingOf } from "./shape.ts";

// The host gives up on a check after 30 seconds, so waits and further lookups stop before that.
const pollBudgetMs = 20_000;

type Cursor = { since: string; ids: string[] };

function cursorOf(state: JsonValue): Cursor | null {
  if (!isRecord(state) || typeof state.since !== "string") return null;
  const ids = Array.isArray(state.ids) ? state.ids : [];
  return { since: state.since, ids: ids.filter((id): id is string => typeof id === "string") };
}

export async function pollNewMeetings(
  source: CalendlyCall,
  watch: { eventType: JsonValue; state: JsonValue; limit: number },
): Promise<PollResult> {
  const deadline = Date.now() + pollBudgetMs;
  const call = { ...source, deadline };
  const eventType = isBlank(watch.eventType) ? null : eventTypeIdOf(watch.eventType);
  const account = await accountOf(call);
  const saved = cursorOf(watch.state);
  if (!saved) return { items: [], state: { since: new Date().toISOString(), ids: [] } };
  const since = Date.parse(saved.since);
  const { items: events } = await listAll(
    call,
    {
      url: `${apiBase}/scheduled_events`,
      query: {
        user: account.uri,
        status: "active",
        min_start_time: saved.since,
        sort: "start_time:asc",
      },
    },
    maxListResults,
  );
  const taken = events
    .flatMap((value) => {
      const event = recordOf(value);
      const id = idFromUri(event.uri);
      const time = Date.parse(stringOf(event.created_at) ?? "");
      const isFresh = time > since || (time === since && id !== null && !saved.ids.includes(id));
      const isWanted = !eventType || idFromUri(event.event_type) === eventType;
      return id && isFresh && isWanted ? [{ id, time, event }] : [];
    })
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))
    .slice(0, watch.limit);
  const items: JsonValue[] = [];
  const checked: typeof taken = [];
  for (const meeting of taken) {
    if (checked.length > 0 && Date.now() >= deadline) break;
    const { id, event } = meeting;
    const { items: invitees } = await listAll(
      call,
      {
        url: `${apiBase}/scheduled_events/${encodeURIComponent(id)}/invitees`,
        query: { status: "active", sort: "created_at:asc" },
      },
      1,
    );
    checked.push(meeting);
    if (!isRecord(invitees[0])) continue;
    const invitee = invitees[0];
    items.push(meetingOf(invitee, event, Boolean(invitee.old_invitee), { event, invitee }));
  }
  const last = checked.at(-1);
  if (!last) return { items: [], state: saved };
  const atLast = checked.filter(({ time }) => time === last.time).map(({ id }) => id);
  const kept = last.time === since ? saved.ids : [];
  return {
    items,
    state: { since: new Date(last.time).toISOString(), ids: [...kept, ...atLast] },
  };
}
