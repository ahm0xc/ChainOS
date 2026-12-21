import { useRouter } from "@tanstack/react-router";
import { useTransition } from "react";
import type { FormEvent } from "react";

import { notifyError } from "~/components/app/notify";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { renameWorkflow } from "~/lib/workflows/functions";

export function RenameWorkflowDialog({
  workflow,
  onOpenChange,
}: {
  workflow: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workflow) return;
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name || name === workflow.name) {
      onOpenChange(false);
      return;
    }
    startTransition(async () => {
      try {
        await renameWorkflow({ data: { workflowId: workflow.id, name } });
        onOpenChange(false);
        await router.invalidate();
      } catch (error) {
        notifyError("Couldn’t rename the workflow", error);
      }
    });
  }

  return (
    <Dialog open={workflow !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        {workflow && (
          <form key={workflow.id} onSubmit={rename} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Rename workflow</DialogTitle>
              <DialogDescription>Choose a new name for {workflow.name}.</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor={`rename-workflow-${workflow.id}`}>Name</FieldLabel>
              <Input
                id={`rename-workflow-${workflow.id}`}
                name="name"
                defaultValue={workflow.name}
                maxLength={80}
                autoComplete="off"
                required
              />
            </Field>
            <DialogFooter>
              <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
              <Button type="submit" disabled={pending}>
                Rename
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
