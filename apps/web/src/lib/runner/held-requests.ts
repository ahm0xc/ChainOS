import type { WebhookResponse } from "@repo/engine";
import type { JsonValue } from "@repo/engine/graph";

import type { RunStatus } from "~/lib/db/schema";

import { runnerState } from "./state";
import type { HeldOutcome } from "./state";

export function holdRequest(runId: string, timeoutMs: number) {
  return new Promise<HeldOutcome>((resolve) => {
    const timer = setTimeout(() => settle({ kind: "timeout" }), timeoutMs);
    function settle(outcome: HeldOutcome) {
      clearTimeout(timer);
      runnerState.held.delete(runId);
      resolve(outcome);
    }
    runnerState.held.set(runId, settle);
  });
}

export function respondToHeldRequest(runId: string, response: WebhookResponse) {
  runnerState.held.get(runId)?.({ kind: "response", response });
}

export function finishHeldRequest(runId: string, status: RunStatus, output: JsonValue = null) {
  runnerState.held.get(runId)?.({ kind: "finished", status, output });
}

export function armTestListener(token: string, timeoutMs: number) {
  return new Promise<string | null>((resolve) => {
    runnerState.testListeners.get(token)?.("");
    const timer = setTimeout(() => {
      if (runnerState.testListeners.get(token) === listener) {
        runnerState.testListeners.delete(token);
      }
      resolve(null);
    }, timeoutMs);
    function listener(runId: string) {
      clearTimeout(timer);
      resolve(runId || null);
    }
    runnerState.testListeners.set(token, listener);
  });
}

export function takeTestListener(token: string) {
  const listener = runnerState.testListeners.get(token);
  if (listener) runnerState.testListeners.delete(token);
  return listener ?? null;
}

export function hasTestListener(token: string) {
  return runnerState.testListeners.has(token);
}
