import { Badge } from "~/components/ui/badge";
import type { RunStatus, RunTrigger } from "~/lib/db/schema";

const statusLabels: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting",
  success: "Succeeded",
  error: "Failed",
  canceled: "Canceled",
};

const statusVariants = {
  queued: "warning",
  running: "info",
  waiting: "warning",
  success: "success",
  error: "destructive",
  canceled: "secondary",
} as const;

const triggerLabels: Record<RunTrigger, string> = {
  manual: "Manual",
  webhook: "Webhook",
  schedule: "Schedule",
  workflow: "Another workflow",
  mcp: "AI agent",
  api: "API",
  form: "Form",
  poll: "Poll",
  error: "Failed workflow",
};

export const runStatusOptions = Object.keys(statusLabels) as RunStatus[];

export function parseRunStatus(value: unknown): RunStatus | undefined {
  return runStatusOptions.find((status) => status === value);
}

export function runStatusLabel(status: RunStatus) {
  return statusLabels[status];
}

export function runTriggerLabel(trigger: RunTrigger) {
  return triggerLabels[trigger];
}

export function RunStatusBadge({ status }: { status: RunStatus }) {
  return <Badge variant={statusVariants[status]}>{statusLabels[status]}</Badge>;
}
