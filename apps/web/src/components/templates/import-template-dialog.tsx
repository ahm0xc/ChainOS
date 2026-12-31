import { useRouter } from "@tanstack/react-router";
import { useTransition } from "react";
import type { FormEvent } from "react";

import type { ProjectChoice } from "~/components/app/new-workflow-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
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
import { NativeSelect, NativeSelectOption } from "~/components/ui/native-select";
import { importTemplate, importTemplatePayload } from "~/lib/templates/functions";
import type { PortablePayload } from "~/lib/templates/schemas";

import { missingSetupNotice } from "./template-meta";

export function ImportTemplateDialog({
  open,
  onOpenChange,
  projects,
  defaultName,
  source,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectChoice[];
  defaultName: string;
  source:
    | { kind: "token"; token: string; source: "link" | "directory" }
    | { kind: "payload"; payload: PortablePayload };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const isWorkflowFile = source.kind === "payload" && source.payload.format === "chainos-workflow";
  const noun = isWorkflowFile ? "workflow" : "template";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const projectId = String(formData.get("projectId") ?? "");
    const name = String(formData.get("name") ?? "").trim();
    if (!projectId) return;
    startTransition(async () => {
      try {
        const created =
          source.kind === "payload"
            ? await importTemplatePayload({
                data: {
                  payload: source.payload,
                  projectId,
                  name: name || undefined,
                },
              })
            : await importTemplate({
                data: {
                  token: source.token,
                  projectId,
                  name: name || undefined,
                  source: source.source,
                },
              });
        onOpenChange(false);
        notifySuccess(`Imported ${noun}`, missingSetupNotice(created.missing));
        await router.navigate({
          to: "/p/$projectSlug/$workflowId",
          params: { projectSlug: created.projectSlug, workflowId: created.id },
          search: { setup: true },
        });
      } catch (error) {
        notifyError(`Couldn’t import the ${noun}`, error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Import {noun}</DialogTitle>
            <DialogDescription>
              Pick the project it belongs to. You can rename it before it is created as a draft.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="import-template-name">Name</FieldLabel>
            <Input
              id="import-template-name"
              name="name"
              defaultValue={defaultName}
              maxLength={80}
              autoComplete="off"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="import-template-project">Project</FieldLabel>
            <NativeSelect
              id="import-template-project"
              name="projectId"
              className="w-full"
              defaultValue={projects[0]?.id}
              required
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
              Import
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
