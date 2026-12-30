import type { WebhookResponse } from "@repo/engine";
import type { JsonValue } from "@repo/engine/graph";

import type { RunStatus } from "~/lib/db/schema";
import type { RunEvent } from "~/lib/runs/types";

export type HeldOutcome =
  | { kind: "response"; response: WebhookResponse }
  | { kind: "finished"; status: RunStatus; output: JsonValue }
  | { kind: "timeout" };

type RunnerState = {
  ready: Promise<void> | null;
  pumping: boolean;
  pumpAgain: boolean;
  running: number;
  active: Map<string, AbortController>;
  stopping: Set<string>;
  listeners: Map<string, Set<(event: RunEvent) => void>>;
  runningNodes: Map<string, Set<string>>;
  stepFlushes: Map<string, () => Promise<void>>;
  held: Map<string, (outcome: HeldOutcome) => void>;
  testListeners: Map<string, (runId: string) => void>;
  maintenanceTimer: ReturnType<typeof setInterval> | null;
  reviewSweepTimer: ReturnType<typeof setInterval> | null;
  schedulerTimer: ReturnType<typeof setTimeout> | null;
  scheduling: boolean;
  scheduleAgain: boolean;
};

const holder = globalThis as typeof globalThis & { __chainosRunner?: RunnerState };

// Kept on globalThis so a dev-server module reload reuses the one worker instead of starting a second.
export const runnerState: RunnerState = (holder.__chainosRunner ??= {
  ready: null,
  pumping: false,
  pumpAgain: false,
  running: 0,
  active: new Map(),
  stopping: new Set(),
  listeners: new Map(),
  runningNodes: new Map(),
  stepFlushes: new Map(),
  held: new Map(),
  testListeners: new Map(),
  maintenanceTimer: null,
  reviewSweepTimer: null,
  schedulerTimer: null,
  scheduling: false,
  scheduleAgain: false,
});
