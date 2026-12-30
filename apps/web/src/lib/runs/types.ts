import type { JsonValue } from "@repo/engine/graph";

import type { RunError, RunStatus, RunTrigger } from "~/lib/db/schema";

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
  waitUntil: number | null;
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
  approval: StepApproval | null;
  attempts: StepAttempt[] | null;
};

export type StepAttempt = {
  startedAt: number;
  finishedAt: number;
  error: string | null;
  waitMs: number | null;
  retryAfter: boolean;
  notRetried: string | null;
};

export type StepApproval = {
  decision: "approved" | "rejected";
  decidedBy: string | null;
  via: string;
  reason: string | null;
  requestedAt: number;
  decidedAt: number;
};

export const approvalReasonMax = 500;

export type RunEvent =
  | { type: "snapshot"; run: RunView; steps: StepView[]; runningNodeIds: string[] }
  | { type: "running"; nodeIds: string[] }
  | { type: "step"; step: StepView }
  | { type: "status"; run: RunView }
  | { type: "finished"; run: RunView };

export function isFinished(status: RunStatus) {
  return status === "success" || status === "error" || status === "canceled";
}
