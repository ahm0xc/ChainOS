import type { StepView } from "~/lib/runs/types";

export type NodeRunStatus = "running" | "waiting" | "success" | "error";

export function nodeStatusesOf(
  steps: StepView[],
  runningNodeIds: string[],
  waitingNodeId: string | null = null,
) {
  const statuses = new Map<string, NodeRunStatus>();
  for (const step of steps) statuses.set(step.nodeId, step.status);
  for (const nodeId of runningNodeIds) statuses.set(nodeId, "running");
  if (waitingNodeId) statuses.set(waitingNodeId, "waiting");
  return statuses;
}

export function stepsOfNode(steps: StepView[], nodeId: string) {
  return steps.filter((step) => step.nodeId === nodeId);
}
