import { db } from "~/lib/db";
import { runStep } from "~/lib/db/schema";
import { toStepView } from "~/lib/runs/views";

import { publishRunEvent } from "./events";
import { runnerState } from "./state";

type StepRow = Required<typeof runStep.$inferInsert>;

const flushDelayMs = 25;
const groupSteps = 50;
const groupBytes = 1024 * 1024;
// A run waits for the database only once this many groups are left to save.
const maxPendingGroups = 4;

export type StepRecorder = ReturnType<typeof createStepRecorder>;

// Steps are saved in groups while the run goes on, so a node never waits for the one before it to be
// written. A server that stops suddenly can lose the steps of the last few milliseconds.
export function createStepRecorder(runId: string) {
  let pending: StepRow[] = [];
  let pendingBytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<void> = Promise.resolve();
  let failure: { error: unknown } | null = null;

  function takePending() {
    clearTimeout(timer);
    timer = undefined;
    const rows = pending;
    pending = [];
    pendingBytes = 0;
    return rows;
  }

  async function write() {
    const rows = takePending();
    if (rows.length === 0 || failure) return;
    try {
      await db.insert(runStep).values(rows);
    } catch (error) {
      failure = { error };
    }
  }

  function flush() {
    writing = writing.then(write);
    return writing;
  }

  function throwIfFailed() {
    if (failure) throw failure.error;
  }

  async function record(row: StepRow, bytes: number) {
    throwIfFailed();
    pending.push(row);
    pendingBytes += bytes;
    publishRunEvent(runId, { type: "step", step: toStepView(row) });
    const groups = Math.max(pending.length / groupSteps, pendingBytes / groupBytes);
    if (groups < 1) {
      timer ??= setTimeout(() => void flush(), flushDelayMs);
      return;
    }
    const flushed = flush();
    if (groups >= maxPendingGroups) {
      await flushed;
      throwIfFailed();
    }
  }

  async function save() {
    await flush();
    throwIfFailed();
  }

  // Saves the steps that are left together with the end of the run. Whoever reads the steps meanwhile
  // waits for it, and steps that could not be saved are kept for another try.
  async function saveWith<T>(commit: (rows: StepRow[]) => Promise<T>) {
    await writing;
    throwIfFailed();
    const rows = takePending();
    const committed = commit(rows);
    writing = committed.then(
      () => undefined,
      () => {
        pending = [...rows, ...pending];
      },
    );
    return committed;
  }

  function close() {
    clearTimeout(timer);
    if (runnerState.stepFlushes.get(runId) === flush) runnerState.stepFlushes.delete(runId);
  }

  runnerState.stepFlushes.set(runId, flush);
  return { record, save, saveWith, close };
}

// Call this before reading the steps of a run that may still be going.
export async function flushSteps(runId: string) {
  await runnerState.stepFlushes.get(runId)?.();
}
