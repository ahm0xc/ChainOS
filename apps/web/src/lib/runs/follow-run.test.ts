import { describe, expect, test } from "bun:test";

import { followRun } from "~/lib/runs/follow-run";
import type { RunSource } from "~/lib/runs/follow-run";
import type { RunEvent, RunView } from "~/lib/runs/types";

const minute = 60_000;

function runOf(status: RunView["status"]) {
  return { id: "run_1", status } as RunView;
}

function settle() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

function harness(initial: RunView["status"]) {
  const timers = new Map<number, { at: number; callback: () => void }>();
  const sources: RunSource[] = [];
  const events: RunEvent[] = [];
  const finished: RunView[] = [];
  const opens: number[] = [];
  const state = {
    now: 0,
    timerId: 0,
    status: initial,
    hidden: false,
    streamUp: false,
    connectMs: 0,
    pollFails: false,
    polls: 0,
    listener: null as (() => void) | null,
  };

  function nextTimer(until: number) {
    let next: { id: number; at: number; callback: () => void } | undefined;
    for (const [id, timer] of timers) {
      if (timer.at <= until && (!next || timer.at < next.at)) next = { id, ...timer };
    }
    return next;
  }

  async function advance(ms: number) {
    const until = state.now + ms;
    await settle();
    for (let next = nextTimer(until); next; next = nextTimer(until)) {
      timers.delete(next.id);
      state.now = next.at;
      next.callback();
      await settle();
    }
    state.now = until;
  }

  function setTimer(callback: () => void, ms: number) {
    state.timerId += 1;
    timers.set(state.timerId, { at: state.now + ms, callback });
    return state.timerId;
  }

  function broadcast(event: RunEvent) {
    for (const source of sources) {
      if (source.readyState === 1) source.onmessage?.({ data: JSON.stringify(event) });
    }
  }

  function openSource() {
    const source: RunSource = {
      readyState: 0,
      onmessage: null,
      onerror: null,
      close: () => {
        source.readyState = 2;
      },
    };
    sources.push(source);
    opens.push(state.now);
    setTimer(() => {
      if (source.readyState === 2) return;
      if (state.streamUp) {
        source.readyState = 1;
        source.onmessage?.({
          data: JSON.stringify({
            type: "snapshot",
            run: runOf(state.status),
            steps: [],
            runningNodeIds: [],
          }),
        });
        return;
      }
      source.readyState = 2;
      source.onerror?.();
    }, state.connectMs);
    return source;
  }

  async function getRun() {
    state.polls += 1;
    if (state.pollFails) throw new Error("not found");
    return { run: runOf(state.status), steps: [], runningNodeIds: [] };
  }

  function setHidden(hidden: boolean) {
    state.hidden = hidden;
    state.listener?.();
  }

  async function pollsIn(ms: number) {
    const before = state.polls;
    await advance(ms);
    return state.polls - before;
  }

  const stop = followRun(
    {
      runId: "run_1",
      status: initial,
      onEvent: (event) => events.push(event),
      onFinished: (run) => finished.push(run),
    },
    {
      openSource,
      getRun,
      setTimer,
      clearTimer: (timer) => timers.delete(timer as number),
      isHidden: () => state.hidden,
      onVisibilityChange: (listener) => {
        state.listener = listener;
        return () => {
          state.listener = null;
        };
      },
    },
  );

  return {
    state,
    timers,
    sources,
    opens,
    events,
    finished,
    advance,
    broadcast,
    setHidden,
    pollsIn,
    stop,
  };
}

describe("followRun in the fallback state", () => {
  test("getRun calls per minute", async () => {
    const running = harness("running");
    await running.advance(5 * minute);
    const runningCalls = await running.pollsIn(minute);

    const waiting = harness("waiting");
    await waiting.advance(5 * minute);
    const waitingCalls = await waiting.pollsIn(minute);

    const hidden = harness("running");
    await hidden.advance(5 * minute);
    hidden.setHidden(true);
    const hiddenCalls = await hidden.pollsIn(minute);

    expect(runningCalls).toBe(12);
    expect(waitingCalls).toBe(2);
    expect(hiddenCalls).toBe(0);
  });

  test("reopens the stream at 5 s growing to 30 s before and while polling", async () => {
    const run = harness("running");
    await run.advance(4999);
    expect(run.state.polls).toBe(0);
    await run.advance(2 * minute);
    expect(run.opens.slice(0, 6)).toEqual([0, 5000, 15_000, 35_000, 65_000, 95_000]);
  });

  test("a stream that reopens ends the polling", async () => {
    const run = harness("running");
    await run.advance(minute);
    run.state.streamUp = true;
    await run.advance(minute);
    expect(run.events.at(-1)?.type).toBe("snapshot");
    expect(await run.pollsIn(5 * minute)).toBe(0);
    expect(run.timers.size).toBe(0);
  });

  test("keeps polling a waiting run until it finishes", async () => {
    const run = harness("waiting");
    await run.advance(10 * minute);
    expect(run.finished).toEqual([]);
    expect(await run.pollsIn(minute)).toBe(2);
    run.state.status = "success";
    await run.advance(minute);
    expect(run.finished.map((finished) => finished.status)).toEqual(["success"]);
    expect(run.timers.size).toBe(0);
    expect(run.state.listener).toBeNull();
  });

  test("polls once immediately when the tab is shown again", async () => {
    const run = harness("waiting");
    await run.advance(5 * minute);
    run.setHidden(true);
    expect(run.timers.size).toBe(0);
    await run.advance(10 * minute);
    const before = run.state.polls;
    run.setHidden(false);
    await run.advance(0);
    expect(run.state.polls - before).toBe(1);
    expect(await run.pollsIn(minute)).toBe(2);
  });

  test("gives up after five failed polls", async () => {
    const run = harness("running");
    run.state.pollFails = true;
    await run.advance(10 * minute);
    expect(run.state.polls).toBe(5);
    expect(run.timers.size).toBe(0);
    expect(run.state.listener).toBeNull();
    expect(run.sources.length).toBeLessThan(6);
  });

  test("stopping clears the timers and the listener", async () => {
    const run = harness("running");
    await run.advance(minute);
    run.stop();
    expect(run.timers.size).toBe(0);
    expect(run.state.listener).toBeNull();
    expect(await run.pollsIn(5 * minute)).toBe(0);
  });

  test("hiding and showing the tab while the stream reopens leaves one stream", async () => {
    const run = harness("running");
    await run.advance(1000);
    run.state.streamUp = true;
    run.state.connectMs = 1000;
    await run.advance(4500);
    expect(run.sources.length).toBe(2);
    run.setHidden(true);
    run.setHidden(false);
    await run.advance(2 * minute);
    expect(run.sources.filter((source) => source.readyState !== 2).length).toBe(1);
    expect(run.sources.length).toBe(2);
    expect(run.timers.size).toBe(0);
    const before = run.events.length;
    run.broadcast({ type: "running", nodeIds: ["node_1"] });
    expect(run.events.length - before).toBe(1);
    run.stop();
    expect(run.sources.every((source) => source.readyState === 2)).toBe(true);
  });

  test("a stream that was replaced is closed and no longer heard", async () => {
    const run = harness("running");
    run.state.connectMs = minute;
    await run.advance(5000);
    const first = run.sources[0];
    if (!first) throw new Error("no stream was opened");
    expect(run.sources.length).toBe(2);
    const before = run.events.length;
    first.onmessage?.({ data: JSON.stringify({ type: "running", nodeIds: [] }) });
    expect(run.events.length).toBe(before);
  });
});
