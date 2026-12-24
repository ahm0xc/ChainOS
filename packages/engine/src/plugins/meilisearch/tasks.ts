import type { JsonValue } from "../../graph.ts";
import { sleep } from "../../sleep.ts";
import { callMeilisearch, hintedMessageOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { MeilisearchCall } from "./api.ts";

export type Task = ReturnType<typeof taskOf>;

export type TaskWait = {
  wait: boolean;
  waitMs: number;
  pollMs?: number[];
  signal?: AbortSignal;
};

const pollSteps = [250, 500, 1000, 2000, 5000];
const pendingStatuses = new Set(["enqueued", "processing"]);

export function taskOf(value: JsonValue | undefined) {
  const task = recordOf(value);
  const uid = numberOf(task.uid) ?? numberOf(task.taskUid);
  if (uid === null) throw new Error("Meilisearch did not return a task.");
  return {
    uid,
    taskUid: uid,
    indexUid: stringOf(task.indexUid),
    status: stringOf(task.status) ?? "",
    type: stringOf(task.type) ?? "",
    details: task.details ?? null,
    error: task.error ?? null,
    duration: stringOf(task.duration),
    enqueuedAt: stringOf(task.enqueuedAt),
    startedAt: stringOf(task.startedAt),
    finishedAt: stringOf(task.finishedAt),
  };
}

function assertSucceeded(task: Task) {
  if (task.status === "canceled") throw new Error(`Meilisearch task ${task.uid} was canceled.`);
  if (task.status !== "failed") return;
  const error = recordOf(task.error);
  const message = stringOf(error.message);
  throw new Error(
    message
      ? `Meilisearch task ${task.uid} failed: ${hintedMessageOf(message, stringOf(error.code))}`
      : `Meilisearch task ${task.uid} failed.`,
  );
}

export async function readTask(call: MeilisearchCall, uid: number) {
  return taskOf(await callMeilisearch(call, { path: `/tasks/${uid}` }));
}

async function followTask(call: MeilisearchCall, first: Task, options: TaskWait) {
  const steps = options.pollMs ?? pollSteps;
  const deadline = Date.now() + options.waitMs;
  let task = first;
  for (let poll = 0; pendingStatuses.has(task.status); poll++) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    await sleep(Math.min(steps[Math.min(poll, steps.length - 1)] ?? 5000, left), options.signal);
    task = await readTask(call, task.uid);
  }
  return task;
}

export async function settleTask(call: MeilisearchCall, task: Task, options: TaskWait) {
  if (!options.wait) return task;
  let settled: Task;
  try {
    settled = await followTask(call, task, options);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Meilisearch accepted task ${task.uid}, but its status could not be read. Check it with Get Task before trying again. ${reason}`,
    );
  }
  assertSucceeded(settled);
  return settled;
}

export async function waitForTask(call: MeilisearchCall, uid: number, options: TaskWait) {
  const task = await readTask(call, uid);
  if (!options.wait) return task;
  const settled = await followTask(call, task, options);
  assertSucceeded(settled);
  return settled;
}
