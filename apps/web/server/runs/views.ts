import type { RunView, StepView } from "#shared/runs/types.ts";

import type { run, runStep } from "../db/schema";

export function toRunView(row: typeof run.$inferSelect): RunView {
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
  };
}
