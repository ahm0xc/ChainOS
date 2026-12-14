import type { JsonValue } from "@repo/engine/graph";

import type { RunError, RunStatus, RunTrigger } from "../../server/db/schema";

export type RunView = {
  id: string;
  workflowId: string;
  status: RunStatus;
  trigger: RunTrigger;
  triggerNodeId: string;
  error: RunError | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
};

export type StepView = {
  id: string;
  nodeId: string;
  seq: number;
  status: "success" | "error";
  input: JsonValue;
  output: JsonValue;
  error: string | null;
  startedAt: number;
  finishedAt: number;
};

export type RunEvent =
  | { type: "snapshot"; run: RunView; steps: StepView[]; runningNodeIds: string[] }
  | { type: "running"; nodeIds: string[] }
  | { type: "step"; step: StepView }
  | { type: "finished"; run: RunView };

export function isFinished(status: RunStatus) {
  return status === "success" || status === "error" || status === "canceled";
}
