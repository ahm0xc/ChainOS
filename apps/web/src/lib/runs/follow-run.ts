import { isFinished } from "~/lib/runs/types";
import type { RunEvent, RunView, StepView } from "~/lib/runs/types";

export type RunSource = {
  readyState: number;
  onmessage: ((message: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  close: () => void;
};

export type RunSnapshot = { run: RunView; steps: StepView[]; runningNodeIds: string[] };

export type FollowRunEnv = {
  openSource: (url: string) => RunSource;
  getRun: (runId: string) => Promise<RunSnapshot>;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  isHidden: () => boolean;
  onVisibilityChange: (listener: () => void) => () => void;
};

export type FollowRunOptions = {
  runId: string;
  status?: RunView["status"];
  onEvent: (event: RunEvent) => void;
  onFinished: (run: RunView) => void;
};

const sourceClosed = 2;
const maxPollFailures = 5;
const reconnectBaseMs = 5000;
const reconnectMaxMs = 30_000;
const runningPollMs = 5000;
const waitingPollMs = 30_000;

function endsRun(event: RunEvent) {
  return event.type === "finished" || (event.type === "snapshot" && isFinished(event.run.status));
}

export function followRun(options: FollowRunOptions, env: FollowRunEnv) {
  const { runId, onEvent, onFinished } = options;
  let status = options.status;
  let done = false;
  let fallback = false;
  let polling = false;
  let closures = 0;
  let failures = 0;
  let pollId = 0;
  let source: RunSource | undefined;
  let reconnectTimer: unknown;
  let pollTimer: unknown;

  function clearTimers() {
    env.clearTimer(reconnectTimer);
    env.clearTimer(pollTimer);
  }

  function stop() {
    done = true;
    source?.close();
    clearTimers();
    unsubscribe();
  }

  function schedulePoll() {
    env.clearTimer(pollTimer);
    if (env.isHidden()) return;
    pollTimer = env.setTimer(
      () => void poll(),
      status === "waiting" ? waitingPollMs : runningPollMs,
    );
  }

  async function poll() {
    polling = true;
    pollId += 1;
    const id = pollId;
    env.clearTimer(pollTimer);
    try {
      const result = await env.getRun(runId);
      if (done || id !== pollId) return;
      failures = 0;
      status = result.run.status;
      onEvent({ type: "snapshot", ...result });
      if (isFinished(result.run.status)) {
        onFinished(result.run);
        stop();
        return;
      }
    } catch {
      if (done || id !== pollId) return;
      failures += 1;
      if (failures >= maxPollFailures) {
        stop();
        return;
      }
    }
    schedulePoll();
  }

  function scheduleReconnect() {
    env.clearTimer(reconnectTimer);
    const delay = Math.min(reconnectBaseMs * 2 ** (closures - 1), reconnectMaxMs);
    reconnectTimer = env.setTimer(open, delay);
  }

  function open() {
    source?.close();
    const opened = env.openSource(`/api/runs/${runId}/events`);
    source = opened;
    opened.onmessage = (message) => {
      if (opened !== source) return;
      const event = JSON.parse(String(message.data)) as RunEvent;
      // A poll still in flight holds an older snapshot than the stream, so its result is dropped.
      pollId += 1;
      clearTimers();
      fallback = false;
      polling = false;
      closures = 0;
      failures = 0;
      if (event.type !== "running" && event.type !== "step") status = event.run.status;
      onEvent(event);
      if (event.type === "finished") onFinished(event.run);
      if (endsRun(event)) stop();
    };
    opened.onerror = () => {
      if (done || opened !== source || opened.readyState !== sourceClosed) return;
      fallback = true;
      closures += 1;
      if (env.isHidden()) return;
      scheduleReconnect();
      if (closures > 1 && !polling) void poll();
    };
  }

  const unsubscribe = env.onVisibilityChange(() => {
    if (done || !fallback) return;
    if (env.isHidden()) {
      clearTimers();
      return;
    }
    if (source?.readyState === sourceClosed) scheduleReconnect();
    void poll();
  });

  open();

  return stop;
}
