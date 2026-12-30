import type { StepAttempt as RecordedAttempt } from "@repo/engine";

import { run } from "~/lib/db/schema";
import type { runStep } from "~/lib/db/schema";

import type { RunView, StepAttempt, StepView } from "./types";

export const runViewColumns = {
  id: run.id,
  workflowId: run.workflowId,
  status: run.status,
  trigger: run.trigger,
  triggerNodeId: run.triggerNodeId,
  error: run.error,
  createdAt: run.createdAt,
  startedAt: run.startedAt,
  finishedAt: run.finishedAt,
  waitUntil: run.waitUntil,
};

export function toRunView(
  row: Pick<typeof run.$inferSelect, keyof typeof runViewColumns>,
): RunView {
  return {
    id: row.id,
    workflowId: row.workflowId,
    status: row.status,
    trigger: row.trigger,
    triggerNodeId: row.triggerNodeId,
    error: row.error,
    createdAt: row.createdAt.getTime(),
    startedAt: row.startedAt?.getTime() ?? null,
    finishedAt: row.finishedAt?.getTime() ?? null,
    waitUntil: row.waitUntil?.getTime() ?? null,
  };
}

export function toStepView(row: typeof runStep.$inferSelect): StepView {
  return {
    id: row.id,
    nodeId: row.nodeId,
    seq: row.seq,
    status: row.status,
    input: row.input ?? null,
    output: row.output ?? null,
    error: row.error,
    startedAt: row.startedAt.getTime(),
    finishedAt: row.finishedAt.getTime(),
    approval: row.approval
      ? {
          decision: row.approval.decision,
          decidedBy: row.approval.decidedBy,
          via: row.approval.via,
          reason: row.approval.reason,
          requestedAt: row.approval.requestedAt,
          decidedAt: row.approval.decidedAt,
        }
      : null,
    attempts: row.attempts?.map(toAttemptView) ?? null,
  };
}

export function toAttemptView(attempt: RecordedAttempt): StepAttempt {
  return {
    startedAt: attempt.startedAt,
    finishedAt: attempt.finishedAt,
    error: attempt.error,
    waitMs: attempt.waitMs ?? null,
    retryAfter: attempt.retryAfter === true,
    notRetried: attempt.notRetried ?? null,
  };
}
