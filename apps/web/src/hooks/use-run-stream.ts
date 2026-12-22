import { useEffect, useRef, useState } from "react";

import { playSound } from "~/hooks/use-sounds";
import { getRun } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";
import type { RunEvent, RunView, StepView } from "~/lib/runs/types";

export type RunStream = {
  run: RunView | null;
  steps: StepView[];
  runningNodeIds: string[];
};

type InitialRun = { run: RunView; steps: StepView[]; runningNodeIds: string[] };

const maxPollFailures = 5;

function streamOf(initial: InitialRun | undefined): RunStream {
  return {
    run: initial?.run ?? null,
    steps: initial?.steps ?? [],
    runningNodeIds: initial?.runningNodeIds ?? [],
  };
}

function applyEvent(stream: RunStream, event: RunEvent): RunStream {
  if (event.type === "snapshot") {
    return {
      run: event.run,
      steps: event.steps,
      runningNodeIds: isFinished(event.run.status) ? [] : event.runningNodeIds,
    };
  }
  if (event.type === "running") {
    return { ...stream, runningNodeIds: event.nodeIds };
  }
  if (event.type === "step") {
    if (stream.steps.some((step) => step.id === event.step.id)) return stream;
    const steps = [...stream.steps, event.step];
    const last = stream.steps.at(-1);
    if (last && event.step.seq < last.seq) steps.sort((a, b) => a.seq - b.seq);
    return { ...stream, steps };
  }
  if (event.type === "status") {
    return {
      ...stream,
      run: event.run,
      runningNodeIds: event.run.status === "waiting" ? [] : stream.runningNodeIds,
    };
  }
  return { ...stream, run: event.run, runningNodeIds: [] };
}

function playRunCue(run: RunView) {
  if (run.status === "success") playSound("success", { emphasis: "strong" });
  if (run.status === "error") playSound("error", { emphasis: "strong" });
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
        apply({
          type: "snapshot",
          run: result.run,
          steps: result.steps,
          runningNodeIds: result.runningNodeIds,
        });
        if (isFinished(result.run.status)) {
          playRunCue(result.run);
          return;
        }
        failed = 0;
      } catch {
        failed += 1;
        if (done || failed >= maxPollFailures) return;
      }
      pollTimer = setTimeout(() => void poll(failed), 1000);
    }

    const source = new EventSource(`/api/runs/${runId}/events`);
    source.onmessage = (message) => {
      const event = JSON.parse(String(message.data)) as RunEvent;
      apply(event);
      if (event.type === "finished") playRunCue(event.run);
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
