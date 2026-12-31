import { useRouter } from "@tanstack/react-router";
import { useState, useTransition } from "react";
import type { FormEvent, ReactElement } from "react";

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
  DialogTrigger,
} from "~/components/ui/dialog";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { createProject } from "~/lib/projects/functions";

export function NewProjectDialog({
  trigger,
  open: openProp,
  onOpenChange,
}: {
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = openProp ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;
  const [pending, startTransition] = useTransition();

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    startTransition(async () => {
      try {
        const created = await createProject({
          data: { name, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        });
        setOpen(false);
        await router.invalidate();
        await router.navigate({
          to: "/p/$projectSlug",
          params: { projectSlug: created.slug },
        });
      } catch (error) {
        notifyError("Couldn’t create the project", error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogContent>
        <form onSubmit={create} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              A project groups workflows with the secrets and stored values they share.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="new-project-name">Name</FieldLabel>
            <Input
              id="new-project-name"
              name="name"
              placeholder="Marketing"
              maxLength={60}
              autoComplete="off"
              required
            />
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending}>
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
