import { runStatusLabel, runStatusOptions } from "#app/components/app/run-status";
import { NativeSelect, NativeSelectOption } from "#app/components/ui/native-select";

import type { RunStatus } from "../../../server/db/schema";

export function RunStatusFilter({
  value,
  onChange,
}: {
  value: RunStatus | undefined;
  onChange: (status: RunStatus | undefined) => void;
}) {
  return (
    <NativeSelect
      size="sm"
      aria-label="Filter by status"
      value={value ?? ""}
      onChange={(event) =>
        onChange(runStatusOptions.find((status) => status === event.target.value))
      }
    >
      <NativeSelectOption value="">All statuses</NativeSelectOption>
      {runStatusOptions.map((status) => (
        <NativeSelectOption key={status} value={status}>
          {runStatusLabel(status)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

export function RunWorkflowFilter({
  workflows,
  value,
  onChange,
}: {
  workflows: { id: string; name: string }[];
  value: string | undefined;
  onChange: (workflowId: string | undefined) => void;
}) {
  return (
    <NativeSelect
      size="sm"
      aria-label="Filter by workflow"
      className="max-w-[220px]"
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
    >
      <NativeSelectOption value="">All workflows</NativeSelectOption>
      {workflows.map((workflow) => (
        <NativeSelectOption key={workflow.id} value={workflow.id}>
          {workflow.name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
