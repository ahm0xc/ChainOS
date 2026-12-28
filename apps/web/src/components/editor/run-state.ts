import type { StepView } from "~/lib/runs/types";

export type NodeRunStatus = "running" | "waiting" | "success" | "error";

export function nodeStatusesOf(
  steps: StepView[],
  runningNodeIds: string[],
  wait: { nodeId: string; approval: { nodeId: string } | null } | null = null,
) {
  const statuses = new Map<string, NodeRunStatus>();
  for (const step of steps) statuses.set(step.nodeId, step.status);
  for (const nodeId of runningNodeIds) statuses.set(nodeId, "running");
  if (wait) statuses.set(wait.nodeId, "waiting");
  if (wait?.approval) statuses.set(wait.approval.nodeId, "waiting");
  return statuses;
}

export function stepsOfNode(steps: StepView[], nodeId: string) {
  return steps.filter((step) => step.nodeId === nodeId);
}
