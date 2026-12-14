import { useRouter } from "@hamur/adapter-react";
import { GearSixIcon, WarningIcon } from "@phosphor-icons/react";
import { useTransition } from "react";
import type { FormEvent } from "react";

import { ConfirmDialog } from "#app/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "#app/components/app/notify";
import { PageBody } from "#app/components/app/page";
import { Button } from "#app/components/ui/button";
import { Input } from "#app/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "#app/components/ui/input-group";
import { Label } from "#app/components/ui/label";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "#app/components/ui/tray";
import { useProject } from "#app/hooks/use-project";
import { trashProject, updateProject } from "#server";
import { slugPattern } from "#shared/slug.ts";

type Project = { id: string; name: string; slug: string };

function RowHelp({ children }: { children: string }) {
  return (
    <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">{children}</span>
  );
}

function GeneralSettings({ project }: { project: Project }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("name") ?? "").trim();
    const slug = String(formData.get("slug") ?? "").trim();
    if (!name) {
      notifyError("The project needs a name", new Error("Enter a name, then save again."));
      return;
    }
    if (!slugPattern.test(slug)) {
      notifyError(
        "That address won’t work",
        new Error("Use lowercase letters, numbers and single hyphens, like marketing-site."),
      );
      return;
    }
    startTransition(async () => {
      try {
        const saved = await updateProject({ projectId: project.id, name, slug });
        if (saved.slug !== project.slug) {
          await router.navigate(`/p/${saved.slug}/settings`, { replace: true });
        }
        await router.refresh();
        notifySuccess("Project saved");
      } catch (error) {
        notifyError("Couldn’t save the project", error);
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <GearSixIcon weight="fill" />
        <TrayTitle>General</TrayTitle>
        <TrayDescription>What the project is called and where it lives.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <form onSubmit={save} className="flex flex-col" noValidate>
          <TrayRow>
            <Label htmlFor="project-name">Name</Label>
            <Input
              id="project-name"
              name="name"
              defaultValue={project.name}
              maxLength={60}
              autoComplete="off"
            />
          </TrayRow>
          <TrayRow>
            <Label htmlFor="project-slug">Address</Label>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText className="font-mono">/p/</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id="project-slug"
                name="slug"
                className="font-mono"
                defaultValue={project.slug}
                maxLength={48}
                autoComplete="off"
                spellCheck={false}
              />
            </InputGroup>
            <RowHelp>
              Lowercase letters, numbers and hyphens. Links to the old address stop working when you
              change it.
            </RowHelp>
          </TrayRow>
          <TrayFooter>
            <Button type="submit" disabled={pending}>
              Save
            </Button>
          </TrayFooter>
        </form>
      </TrayPanel>
    </Tray>
  );
}

function DangerSettings({ project }: { project: Project }) {
  const router = useRouter();

  async function moveToTrash() {
    try {
      await trashProject({ projectId: project.id });
      await router.navigate("/");
      await router.refresh();
      notifySuccess(
        `Moved ${project.name} to the trash`,
        "Its workflows are switched off. Restore it from the trash to use it again.",
      );
    } catch (error) {
      notifyError("Couldn’t move the project to the trash", error);
    }
  }

  return (
    <Tray>
      <TrayHeader>
        <WarningIcon weight="fill" />
        <TrayTitle>Move to trash</TrayTitle>
      </TrayHeader>
      <TrayPanel>
        <TrayRow className="flex-row items-center gap-4">
          <div className="flex min-w-0 grow flex-col gap-0.5">
            <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
              Move {project.name} to the trash
            </span>
            <RowHelp>
              Every workflow in it is switched off and its webhooks stop answering. You can restore
              the project from the trash until it is emptied.
            </RowHelp>
          </div>
          <ConfirmDialog
            trigger={<Button variant="destructive">Move to trash</Button>}
            title={`Move ${project.name} to the trash?`}
            description="Its workflows are switched off straight away and their webhooks stop answering. You can restore the project from the trash."
            confirmLabel="Move to trash"
            cancelLabel="Keep project"
            onConfirm={moveToTrash}
          />
        </TrayRow>
      </TrayPanel>
    </Tray>
  );
}

export default function ProjectSettings() {
  const project = useProject();

  return (
    <PageBody className="max-w-[720px]">
      <GeneralSettings key={project.id} project={project} />
      <DangerSettings project={project} />
    </PageBody>
  );
}
