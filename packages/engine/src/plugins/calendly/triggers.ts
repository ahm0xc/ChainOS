import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { accountOf, apiBase, isRecord, listAll, recordOf, stringOf } from "./api.ts";
import type { CalendlyCall } from "./api.ts";
import { eventTypeIdOf, isBlank } from "./input.ts";
import { idFromUri, meetingOf } from "./shape.ts";

type Cursor = { since: string; ids: string[] };

function cursorOf(state: JsonValue): Cursor | null {
  if (!isRecord(state) || typeof state.since !== "string") return null;
  const ids = Array.isArray(state.ids) ? state.ids : [];
  return { since: state.since, ids: ids.filter((id): id is string => typeof id === "string") };
}

export async function pollNewMeetings(
  call: CalendlyCall,
  watch: { eventType: JsonValue; state: JsonValue; limit: number },
): Promise<PollResult> {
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
    Number.POSITIVE_INFINITY,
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
  const last = taken.at(-1);
  if (!last) return { items: [], state: saved };
  const items: JsonValue[] = [];
  for (const { id, event } of taken) {
    const { items: invitees } = await listAll(
      call,
      {
        url: `${apiBase}/scheduled_events/${encodeURIComponent(id)}/invitees`,
        query: { status: "active", sort: "created_at:asc" },
      },
      1,
    );
    const invitee = recordOf(invitees[0]);
    items.push(meetingOf(invitee, event, Boolean(invitee.old_invitee), { event, invitee }));
  }
  const atLast = taken.filter(({ time }) => time === last.time).map(({ id }) => id);
  const kept = last.time === since ? saved.ids : [];
  return {
    items,
    state: { since: new Date(last.time).toISOString(), ids: [...kept, ...atLast] },
  };
}
