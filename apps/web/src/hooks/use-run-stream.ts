import { useEffect, useRef, useState } from "react";

import { getRun } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";
import type { RunEvent, RunView, StepView } from "~/lib/runs/types";

export type RunStream = {
  run: RunView | null;
  steps: StepView[];
  runningNodeIds: string[];
};

type InitialRun = { run: RunView; steps: StepView[] };

const maxPollFailures = 5;

function streamOf(initial: InitialRun | undefined): RunStream {
  return {
    run: initial?.run ?? null,
    steps: initial?.steps ?? [],
    runningNodeIds: [],
  };
}

function applyEvent(stream: RunStream, event: RunEvent): RunStream {
  if (event.type === "snapshot") {
    return {
      run: event.run,
      steps: event.steps,
      runningNodeIds: isFinished(event.run.status) ? [] : stream.runningNodeIds,
    };
  }
  if (event.type === "node-start") {
    if (stream.runningNodeIds.includes(event.nodeId)) return stream;
    return { ...stream, runningNodeIds: [...stream.runningNodeIds, event.nodeId] };
  }
  if (event.type === "step") {
    return {
      ...stream,
      steps: stream.steps.some((step) => step.id === event.step.id)
        ? stream.steps
        : [...stream.steps, event.step],
      runningNodeIds: stream.runningNodeIds.filter((id) => id !== event.step.nodeId),
    };
  }
  return { ...stream, run: event.run, runningNodeIds: [] };
}

function endsRun(event: RunEvent) {
  return event.type === "finished" || (event.type === "snapshot" && isFinished(event.run.status));
}

export function useRunStream(runId: string | null, initial?: InitialRun): RunStream {
  const initialRef = useRef(initial);
  const [state, setState] = useState({ runId, stream: streamOf(initial) });

  if (state.runId !== runId) {
    setState({ runId, stream: streamOf(undefined) });
  }

  useEffect(() => {
    if (!runId) return;
    const seed = initialRef.current;
    if (seed && seed.run.id === runId && isFinished(seed.run.status)) return;

    let done = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;

    function apply(event: RunEvent) {
      setState((current) =>
        current.runId === runId ? { runId, stream: applyEvent(current.stream, event) } : current,
      );
    }

    // The stream is the fast path. If it cannot be opened, the run is still
    // followed by reading it once a second.
    async function poll(failures = 0) {
      if (done) return;
      let failed = failures;
      try {
        const result = await getRun({ data: { runId: runId! } });
        if (done) return;
        apply({ type: "snapshot", run: result.run, steps: result.steps });
        if (isFinished(result.run.status)) return;
        failed = 0;
      } catch {
        failed++;
        if (done || failed >= maxPollFailures) return;
      }
      pollTimer = setTimeout(() => void poll(failed), 1000);
    }

    const source = new EventSource(`/api/runs/${runId}/events`);
    source.onmessage = (message) => {
      const event = JSON.parse(String(message.data)) as RunEvent;
      apply(event);
      if (endsRun(event)) {
        done = true;
        source.close();
      }
    };
    source.onerror = () => {
      if (done || source.readyState !== EventSource.CLOSED) return;
      void poll();
    };

    return () => {
      done = true;
      source.close();
      clearTimeout(pollTimer);
    };
  }, [runId]);

  return state.runId === runId ? state.stream : streamOf(undefined);
}
