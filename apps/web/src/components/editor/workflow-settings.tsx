import { SettingsIcon } from "@solar-icons/react/outline/settings";

import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { OptionSelect } from "~/components/ui/option-select";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";

const noErrorWorkflow = "none";

export type ErrorWorkflowOption = { id: string; name: string; hasErrorTrigger: boolean };

export function WorkflowSettingsButton({
  errorWorkflowId,
  workflows,
  onErrorWorkflowChange,
}: {
  errorWorkflowId: string | null;
  workflows: ErrorWorkflowOption[];
  onErrorWorkflowChange: (errorWorkflowId: string | null) => void;
}) {
  const choices = workflows.filter(
    (option) => option.hasErrorTrigger || option.id === errorWorkflowId,
  );
  const picked = workflows.find((option) => option.id === errorWorkflowId) ?? null;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon" aria-label="Workflow settings">
            <SettingsIcon />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-80">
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
