import { useRouter } from "@hamur/adapter-react";
import { useState, useTransition } from "react";
import type { FormEvent, ReactElement } from "react";

import { notifyError } from "#app/components/app/notify";
import { Button } from "#app/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "#app/components/ui/dialog";
import { Field, FieldLabel } from "#app/components/ui/field";
import { Input } from "#app/components/ui/input";
import { renamePlugin } from "#server";

export function RenamePluginDialog({
  installed,
  trigger,
}: {
  installed: { id: string; name: string };
  trigger: ReactElement;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name || name === installed.name) {
      setOpen(false);
      return;
    }
    startTransition(async () => {
      try {
        await renamePlugin({ installedPluginId: installed.id, name });
        setOpen(false);
        await router.refresh();
      } catch (error) {
        notifyError("Couldn’t rename the plugin", error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <form onSubmit={rename} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename {installed.name}</DialogTitle>
            <DialogDescription>Nodes keep using this plugin under its new name.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`rename-${installed.id}`}>Name</FieldLabel>
            <Input
              id={`rename-${installed.id}`}
              name="name"
              defaultValue={installed.name}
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
      </DialogContent>
    </Dialog>
  );
}
