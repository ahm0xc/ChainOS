import type { JsonValue } from "../../graph.ts";
import type { PollResult } from "../contract.ts";
import { callMeilisearch, isRecord, listOf, numberOf, recordOf } from "./api.ts";
import type { MeilisearchCall } from "./api.ts";
import { taskOf } from "./tasks.ts";
import type { Task } from "./tasks.ts";

export const finishedStatuses = ["succeeded", "failed", "canceled"] as const;

type Cursor = { since: string; ids: number[] };

type Filters = { indexUid: string | null; status: string | null; type: string | null };

type Window = { after: number | null; before: number | null };

const epoch = "1970-01-01T00:00:00Z";
const pageSize = 1000;
const maxTasksPerCheck = 5000;
export const maxTaskPages = 30;

function cursorOf(state: JsonValue): Cursor | null {
  if (!isRecord(state) || typeof state.since !== "string") return null;
  const ids = listOf(state.ids).filter((id): id is number => typeof id === "number");
  return { since: state.since, ids };
}

function timeKeyOf(time: string) {
  const [seconds = "", fraction = ""] = time.replace(/(Z|\+00:00)$/, "").split(".");
  return `${seconds}.${fraction.padEnd(9, "0").slice(0, 9)}`;
}

function compareTimes(first: string, second: string) {
  const a = timeKeyOf(first);
  const b = timeKeyOf(second);
  return a < b ? -1 : a > b ? 1 : 0;
}

function justBefore(time: string) {
  return time === epoch ? null : Date.parse(time) - 1;
}

async function taskPage(call: MeilisearchCall, filters: Filters, window: Window, from?: number) {
  const params = new URLSearchParams({
    statuses: filters.status ?? finishedStatuses.join(","),
    limit: String(pageSize),
  });
  if (filters.type) params.set("types", filters.type);
  if (filters.indexUid) params.set("indexUids", filters.indexUid);
  if (window.after !== null) params.set("afterFinishedAt", new Date(window.after).toISOString());
  if (window.before !== null) {
    params.set("beforeFinishedAt", new Date(window.before).toISOString());
  }
  if (from !== undefined) params.set("from", String(from));
  const body = recordOf(await callMeilisearch(call, { path: "/tasks", params }));
  const tasks = listOf(body.results).map(taskOf);
  return { tasks, next: numberOf(body.next), total: numberOf(body.total) ?? tasks.length };
}

async function remainingTasks(
  call: MeilisearchCall,
  filters: Filters,
  window: Window,
  first: Awaited<ReturnType<typeof taskPage>>,
) {
  const tasks = [...first.tasks];
  let next = first.next;
  for (let pages = 1; next !== null; pages++) {
    if (pages === maxTaskPages) {
      throw new Error(
        `More than ${maxTaskPages * pageSize} tasks finished too close together to check. Narrow the trigger to one index or kind of task.`,
      );
    }
    const page = await taskPage(call, filters, window, next);
    tasks.push(...page.tasks);
    next = page.next;
  }
  return tasks;
}

async function earliestTasks(call: MeilisearchCall, filters: Filters, cursor: Cursor) {
  const window: Window = { after: justBefore(cursor.since), before: null };
  let first = await taskPage(call, filters, window);
  while (first.total > maxTasksPerCheck) {
    const start = window.after ?? 0;
    const end =
      window.before ??
      Math.max(...first.tasks.map((task) => Date.parse(task.finishedAt ?? ""))) + 1;
    if (end - start <= 2) break;
    const middle = start + Math.floor((end - start) / 2);
    const half = await taskPage(call, filters, { after: window.after, before: middle });
    if (half.total > cursor.ids.length) {
      window.before = middle;
      first = half;
    } else {
      window.after = middle - 1;
    }
  }
  return remainingTasks(call, filters, window, first);
}

async function startCursor(call: MeilisearchCall): Promise<Cursor> {
  const everything = { indexUid: null, status: null, type: null };
  const newest = await taskPage(call, everything, { after: null, before: null });
  const since = newest.tasks
    .flatMap((task) => task.finishedAt ?? [])
    .sort(compareTimes)
    .at(-1);
  if (!since) return { since: epoch, ids: [] };
  const window = { after: justBefore(since), before: null };
  const latest = await remainingTasks(
    call,
    everything,
    window,
    await taskPage(call, everything, window),
  );
  return {
    since,
    ids: latest
      .filter((task) => task.finishedAt && compareTimes(task.finishedAt, since) === 0)
      .map((task) => task.uid),
  };
}

export async function pollFinishedTasks(
  call: MeilisearchCall,
  watch: Filters & { state: JsonValue; limit: number },
): Promise<PollResult> {
  const cursor = cursorOf(watch.state);
  if (!cursor) return { items: [], state: await startCursor(call) };
  const fresh = (await earliestTasks(call, watch, cursor)).filter(
    (task): task is Task & { finishedAt: string } => {
      if (!task.finishedAt) return false;
      const order = compareTimes(task.finishedAt, cursor.since);
      return order > 0 || (order === 0 && !cursor.ids.includes(task.uid));
    },
  );
  const taken = fresh
    .sort((a, b) => compareTimes(a.finishedAt, b.finishedAt) || a.uid - b.uid)
    .slice(0, watch.limit);
  const last = taken.at(-1);
  if (!last) return { items: [], state: cursor };
  const kept = compareTimes(last.finishedAt, cursor.since) === 0 ? cursor.ids : [];
  const atLast = taken
    .filter((task) => compareTimes(task.finishedAt, last.finishedAt) === 0)
    .map((task) => task.uid);
  return { items: taken, state: { since: last.finishedAt, ids: [...kept, ...atLast] } };
}
