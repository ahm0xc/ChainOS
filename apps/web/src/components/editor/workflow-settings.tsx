import type { RefObject } from "react";

import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { OptionSelect } from "~/components/ui/option-select";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
} from "~/components/ui/popover";

const noErrorWorkflow = "none";

export type ErrorWorkflowOption = { id: string; name: string; hasErrorTrigger: boolean };

export function WorkflowSettingsPopover({
  open,
  anchor,
  onOpenChange,
  errorWorkflowId,
  workflows,
  onErrorWorkflowChange,
}: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
  errorWorkflowId: string | null;
  workflows: ErrorWorkflowOption[];
  onErrorWorkflowChange: (errorWorkflowId: string | null) => void;
}) {
  const choices = workflows.filter(
    (option) => option.hasErrorTrigger || option.id === errorWorkflowId,
  );
  const picked = workflows.find((option) => option.id === errorWorkflowId) ?? null;
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverContent anchor={anchor} align="end" className="w-80">
        <PopoverHeader>
          <PopoverTitle>Workflow settings</PopoverTitle>
          <PopoverDescription>Applies to runs of the published version.</PopoverDescription>
        </PopoverHeader>
        <Field>
          <FieldLabel htmlFor="error-workflow">Error workflow</FieldLabel>
          <OptionSelect
            id="error-workflow"
            value={errorWorkflowId ?? noErrorWorkflow}
            options={[
              { value: noErrorWorkflow, label: "None" },
              ...choices.map((option) => ({ value: option.id, label: option.name })),
            ]}
            onChange={(value) => onErrorWorkflowChange(value === noErrorWorkflow ? null : value)}
          />
          <FieldDescription>
            {picked && !picked.hasErrorTrigger
              ? `${picked.name} has no Error Trigger, so it will not run.`
              : choices.length === 0
                ? "Add an Error Trigger to another workflow in this project to pick it here."
                : "Runs when this workflow fails, except for runs started by hand. It must be published."}
          </FieldDescription>
        </Field>
      </PopoverContent>
    </Popover>
  );
}
