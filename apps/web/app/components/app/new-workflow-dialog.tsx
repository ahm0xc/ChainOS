import type { FormEvent } from "react";

import { Button } from "#app/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#app/components/ui/dialog";
import { Field, FieldLabel } from "#app/components/ui/field";
import { Input } from "#app/components/ui/input";
import { NativeSelect, NativeSelectOption } from "#app/components/ui/native-select";
import { useCreateWorkflow } from "#app/hooks/use-create-workflow";

export type ProjectChoice = { id: string; name: string };

export function NewWorkflowDialog({
  projects,
  open,
  onOpenChange,
}: {
  projects: ProjectChoice[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { pending, create } = useCreateWorkflow();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("name") ?? "").trim();
    const projectId = String(formData.get("projectId") ?? "");
    if (!name || !projectId) return;
    if (await create(projectId, name)) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New workflow</DialogTitle>
            <DialogDescription>
              Give it a name and pick the project it belongs to.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="new-workflow-name">Name</FieldLabel>
            <Input
              id="new-workflow-name"
              name="name"
              placeholder="Customer onboarding"
              maxLength={80}
              autoComplete="off"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="new-workflow-project">Project</FieldLabel>
            <NativeSelect
              id="new-workflow-project"
              name="projectId"
              className="w-full"
              defaultValue={projects[0]?.id}
            >
              {projects.map((project) => (
                <NativeSelectOption key={project.id} value={project.id}>
                  {project.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending || projects.length === 0}>
              Create workflow
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
