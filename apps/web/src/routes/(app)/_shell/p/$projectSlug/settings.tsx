import { isTimeZone } from "@repo/engine/schedule";
import { DangerTriangleIcon as DangerTriangleBoldIcon } from "@solar-icons/react/bold/danger-triangle";
import { SettingsIcon as SettingsBoldIcon } from "@solar-icons/react/bold/settings";
import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { useTransition } from "react";
import type { FormEvent, ReactNode } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeZoneField } from "~/components/app/time-zone-field";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "~/components/ui/input-group";
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { trashProject, updateProject } from "~/lib/projects/functions";
import { slugPattern } from "~/lib/slug";

const projectRoute = getRouteApi("/(app)/_shell/p/$projectSlug");

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/settings")({
  component: ProjectSettings,
  pendingComponent: ProjectSettingsPending,
});

type Project = { id: string; name: string; slug: string; timezone: string };

function RowHelp({ children }: { children: ReactNode }) {
  return (
    <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">{children}</span>
  );
}

function GeneralSettings({ project }: { project?: Project }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("name") ?? "").trim();
    const slug = String(formData.get("slug") ?? "").trim();
    const timezone = String(formData.get("timezone") ?? "").trim();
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
    if (!isTimeZone(timezone)) {
      notifyError(
        "The project needs a time zone",
        new Error("Pick a time zone from the list, then save again."),
      );
      return;
    }
    startTransition(async () => {
      try {
        const saved = await updateProject({
          data: { projectId: project.id, name, slug, timezone },
        });
        if (saved.slug !== project.slug) {
          await router.navigate({
            to: "/p/$projectSlug/settings",
            params: { projectSlug: saved.slug },
            replace: true,
          });
        }
        await router.invalidate();
        notifySuccess("Project saved");
      } catch (error) {
        notifyError("Couldn’t save the project", error);
      }
    });
  }

  return (
    <Tray>
      <TrayHeader>
        <SettingsBoldIcon />
        <TrayTitle>General</TrayTitle>
        <TrayDescription>What the project is called and where it lives.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        <form onSubmit={save} className="flex flex-col" noValidate>
          <TrayRow>
            <Label htmlFor="project-name">Name</Label>
            {project ? (
              <Input
                id="project-name"
                name="name"
                defaultValue={project.name}
                maxLength={60}
                autoComplete="off"
              />
            ) : (
              <Skeleton className="h-8" />
            )}
          </TrayRow>
          <TrayRow>
            <Label htmlFor="project-slug">Address</Label>
            {project ? (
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
            ) : (
              <Skeleton className="h-8" />
            )}
            <RowHelp>
              Lowercase letters, numbers and hyphens. Links to the old address stop working when you
              change it.
            </RowHelp>
          </TrayRow>
          <TrayRow>
            <Label htmlFor="project-timezone">Time zone</Label>
            {project ? (
              <TimeZoneField
                id="project-timezone"
                name="timezone"
                defaultValue={project.timezone}
              />
            ) : (
              <Skeleton className="h-8" />
            )}
            <RowHelp>
              New Schedule Trigger and Date &amp; Time nodes start in this time zone, and today()
              and dates written without a zone are read in it. Schedules you already have keep the
              time zone set on them.
            </RowHelp>
          </TrayRow>
          <TrayFooter>
            <Button type="submit" disabled={pending || !project}>
              Save
            </Button>
          </TrayFooter>
        </form>
      </TrayPanel>
    </Tray>
  );
}

function DangerSettings({ project }: { project?: Project }) {
  const router = useRouter();

  async function moveToTrash() {
    if (!project) return;
    try {
      await trashProject({ data: { projectId: project.id } });
      await router.navigate({ to: "/" });
      await router.invalidate();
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
        <DangerTriangleBoldIcon />
        <TrayTitle>Move to trash</TrayTitle>
      </TrayHeader>
      <TrayPanel>
        <TrayRow className="flex-row items-center gap-4">
          <div className="flex min-w-0 grow flex-col gap-0.5">
            {project ? (
              <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
                Move {project.name} to the trash
              </span>
            ) : (
              <Skeleton className="my-1 h-3 w-48" />
            )}
            <RowHelp>
              Every workflow in it is switched off and its webhooks stop answering. You can restore
              the project from the trash until it is emptied.
            </RowHelp>
          </div>
          <ConfirmDialog
            trigger={
              <Button variant="destructive" disabled={!project}>
                Move to trash
              </Button>
            }
            title={`Move ${project?.name ?? "this project"} to the trash?`}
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

function ProjectSettings() {
  const project = projectRoute.useLoaderData();

  return (
    <PageBody className="max-w-[720px]">
      <GeneralSettings key={`${project.id}:${project.timezone}`} project={project} />
      <DangerSettings project={project} />
    </PageBody>
  );
}

function ProjectSettingsPending() {
  return (
    <PageBody className="max-w-[720px]">
      <GeneralSettings />
      <DangerSettings />
    </PageBody>
  );
}
