import type { StepView } from "#shared/runs/types.ts";

export type NodeRunStatus = "running" | "success" | "error";

export function nodeStatusesOf(steps: StepView[], runningNodeIds: string[]) {
  const statuses = new Map<string, NodeRunStatus>();
  for (const step of steps) statuses.set(step.nodeId, step.status);
  for (const nodeId of runningNodeIds) statuses.set(nodeId, "running");
  return statuses;
}

export function stepsOfNode(steps: StepView[], nodeId: string) {
  return steps.filter((step) => step.nodeId === nodeId);
}
