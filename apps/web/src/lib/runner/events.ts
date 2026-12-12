import type { RunEvent } from "~/lib/runs/types";

import { runnerState } from "./state";

export function publishRunEvent(runId: string, event: RunEvent) {
  for (const listener of runnerState.listeners.get(runId) ?? []) listener(event);
}

export function subscribeToRun(runId: string, listener: (event: RunEvent) => void) {
  const listeners = runnerState.listeners.get(runId) ?? new Set();
  listeners.add(listener);
  runnerState.listeners.set(runId, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) runnerState.listeners.delete(runId);
  };
}
