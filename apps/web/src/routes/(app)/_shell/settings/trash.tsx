import { FolderIcon as FolderBoldIcon } from "@solar-icons/react/bold/folder";
import { TrashBinTrashIcon as TrashBinTrashBoldIcon } from "@solar-icons/react/bold/trash-bin-trash";
import { WorkflowIcon as WorkflowBoldIcon } from "@solar-icons/react/bold/workflow";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useTransition } from "react";

import { ConfirmDialog } from "~/components/app/confirm-dialog";
import { Link } from "~/components/app/link";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { TimeAgo } from "~/components/app/time-ago";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { streamed, useStreamed } from "~/lib/router/streamed";
import { getSettings } from "~/lib/settings/functions";
import {
  listTrash,
  purgeProject,
  purgeWorkflow,
  restoreProject,
  restoreWorkflow,
} from "~/lib/trash/functions";

export const Route = createFileRoute("/(app)/_shell/settings/trash")({
  loader: () =>
    streamed(async () => {
      const [trash, settings] = await Promise.all([listTrash(), getSettings()]);
      return { trash, trashRetentionDays: settings.trashRetentionDays };
    }),
  component: Trash,
  pendingComponent: TrashPending,
});

function TrashedRow({
  name,
  detail,
  deletedAt,
  purgeDescription,
  onRestore,
  onPurge,
}: {
  name: string;
  detail?: string;
  deletedAt: number;
  purgeDescription: string;
  onRestore: () => Promise<void>;
  onPurge: () => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <TrayRow className="flex-row items-center gap-3 py-3">
      <div className="flex min-w-0 grow flex-col">
        <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
          {name}
        </span>
        <span className="text-fg-tertiary truncate text-[12.5px]/[18px]">
          {detail ? `${detail} · ` : ""}Moved to the trash <TimeAgo timestamp={deletedAt} />
        </span>
      </div>
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() => startTransition(onRestore)}
      >
        Restore
      </Button>
      <ConfirmDialog
        trigger={
          <Button variant="ghost" size="sm">
            Delete forever
          </Button>
        }
        title={`Delete ${name} forever?`}
        description={purgeDescription}
        confirmLabel="Delete forever"
        cancelLabel="Keep in trash"
        onConfirm={onPurge}
      />
    </TrayRow>
  );
}

function Trash() {
  const { trash, trashRetentionDays } = useStreamed(Route.useLoaderData());
  const router = useRouter();
  const isEmpty = trash.projects.length === 0 && trash.workflows.length === 0;

  async function run(action: () => Promise<unknown>, done: string, failed: string) {
    try {
      await action();
      await router.invalidate();
      notifySuccess(done);
    } catch (error) {
      notifyError(failed, error);
    }
  }

  return (
    <PageBody className="max-w-[720px]">
      <p className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">
        Anything here is deleted for good {trashRetentionDays}{" "}
        {trashRetentionDays === 1 ? "day" : "days"} after it was moved to the trash. You can change
        that in{" "}
        <Link to="/settings" className="text-brand-strong underline-offset-4 hover:underline">
          General settings
        </Link>
        .
      </p>

      {isEmpty && (
        <Empty className="border-[0.5px]">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <TrashBinTrashBoldIcon />
            </EmptyMedia>
            <EmptyTitle>The trash is empty</EmptyTitle>
            <EmptyDescription>
              Projects and workflows you move to the trash wait here until you restore or delete
              them.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {trash.projects.length > 0 && (
        <Tray>
          <TrayHeader>
            <FolderBoldIcon />
            <TrayTitle>Projects</TrayTitle>
            <TrayDescription>
              Restoring a project brings back its workflows, secrets and stored values.
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            {trash.projects.map((project) => (
              <TrashedRow
                key={project.id}
                name={project.name}
                deletedAt={project.deletedAt}
                purgeDescription="This deletes the project with every workflow, run, secret and stored value in it. You can’t undo this."
                onRestore={() =>
                  run(
                    () => restoreProject({ data: { projectId: project.id } }),
                    `Restored ${project.name}`,
                    "Couldn’t restore the project",
                  )
                }
                onPurge={() =>
                  run(
                    () => purgeProject({ data: { projectId: project.id } }),
                    `Deleted ${project.name}`,
                    "Couldn’t delete the project",
                  )
                }
              />
            ))}
          </TrayPanel>
        </Tray>
      )}

      {trash.workflows.length > 0 && (
        <Tray>
          <TrayHeader>
            <WorkflowBoldIcon />
            <TrayTitle>Workflows</TrayTitle>
            <TrayDescription>Restored workflows come back switched off.</TrayDescription>
          </TrayHeader>
          <TrayPanel>
            {trash.workflows.map((workflow) => (
              <TrashedRow
                key={workflow.id}
                name={workflow.name}
                detail={workflow.projectName}
                deletedAt={workflow.deletedAt}
                purgeDescription="This deletes the workflow with all of its runs and published versions. You can’t undo this."
                onRestore={() =>
                  run(
                    () => restoreWorkflow({ data: { workflowId: workflow.id } }),
                    `Restored ${workflow.name}`,
                    "Couldn’t restore the workflow",
                  )
                }
                onPurge={() =>
                  run(
                    () => purgeWorkflow({ data: { workflowId: workflow.id } }),
                    `Deleted ${workflow.name}`,
                    "Couldn’t delete the workflow",
                  )
                }
              />
            ))}
          </TrayPanel>
        </Tray>
      )}
    </PageBody>
  );
}

function TrashPending() {
  return (
    <PageBody className="max-w-[720px]">
      <Skeleton className="my-1 h-3 w-full max-w-[520px]" />
      <Tray>
        <TrayHeader>
          <Skeleton className="size-[15px] rounded-[4px]" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </TrayHeader>
        <TrayPanel>
          {["w-40", "w-28", "w-36"].map((width) => (
            <TrayRow key={width} className="flex-row items-center gap-3 py-3">
              <div className="flex min-w-0 grow flex-col">
                <Skeleton className={`my-1 h-3 ${width}`} />
                <Skeleton className="my-[3px] h-3 w-48 max-w-full" />
              </div>
              <Skeleton className="h-7 w-[66px]" />
              <Skeleton className="h-7 w-[104px]" />
            </TrayRow>
          ))}
        </TrayPanel>
      </Tray>
    </PageBody>
  );
}
