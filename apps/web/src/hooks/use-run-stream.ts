import { useEffect, useRef, useState } from "react";

import { playSound } from "~/hooks/use-sounds";
import { followRun } from "~/lib/runs/follow-run";
import type { FollowRunEnv, RunSource } from "~/lib/runs/follow-run";
import { getRun } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";
import type { RunEvent, RunView, StepView } from "~/lib/runs/types";

export type RunStream = {
  run: RunView | null;
  steps: StepView[];
  runningNodeIds: string[];
};

type InitialRun = { run: RunView; steps: StepView[]; runningNodeIds: string[] };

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

const browserEnv: FollowRunEnv = {
  openSource: (url) => new EventSource(url) as RunSource,
  getRun: (runId) => getRun({ data: { runId } }),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  isHidden: () => document.hidden,
  onVisibilityChange: (listener) => {
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  },
};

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

    return followRun(
      {
        runId,
        status: seed?.run.id === runId ? seed.run.status : undefined,
        onEvent: (event) =>
          setState((current) =>
            current.runId === runId
              ? { runId, stream: applyEvent(current.stream, event) }
              : current,
          ),
        onFinished: playRunCue,
      },
      browserEnv,
    );
  }, [runId]);

  return state.runId === runId ? state.stream : streamOf(undefined);
}
