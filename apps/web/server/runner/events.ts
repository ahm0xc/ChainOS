import type { RunEvent } from "#shared/runs/types.ts";

import { runnerState } from "./state";

export function publishRunEvent(runId: string, event: RunEvent) {
  for (const listener of runnerState.listeners.get(runId) ?? []) listener(event);
}

export function runningNodeIdsOf(runId: string) {
  return [...(runnerState.runningNodes.get(runId) ?? [])];
}

export function setNodeRunning(runId: string, nodeId: string, running: boolean) {
  const nodes = runnerState.runningNodes.get(runId) ?? new Set();
  if (running) nodes.add(nodeId);
  else nodes.delete(nodeId);
  runnerState.runningNodes.set(runId, nodes);
  publishRunEvent(runId, { type: "running", nodeIds: [...nodes] });
}

export function clearRunningNodes(runId: string) {
  runnerState.runningNodes.delete(runId);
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
