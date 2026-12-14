import { Link, useAsyncData, useRouter } from "@hamur/adapter-react";
import { FolderSimpleIcon, GraphIcon, TrashIcon } from "@phosphor-icons/react";
import { useTransition } from "react";

import { ConfirmDialog } from "#app/components/app/confirm-dialog";
import { notifyError, notifySuccess } from "#app/components/app/notify";
import { PageBody } from "#app/components/app/page";
import { TimeAgo } from "#app/components/app/time-ago";
import { Button } from "#app/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#app/components/ui/empty";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "#app/components/ui/tray";
import { useLoaded } from "#app/hooks/use-loaded";
import {
  getSettings,
  listTrash,
  purgeProject,
  purgeWorkflow,
  restoreProject,
  restoreWorkflow,
} from "#server";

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

export default function Trash() {
  const trash = useLoaded(useAsyncData(listTrash));
  const { trashRetentionDays } = useLoaded(useAsyncData(getSettings));
  const router = useRouter();
  const isEmpty = trash.projects.length === 0 && trash.workflows.length === 0;

  async function run(action: () => Promise<unknown>, done: string, failed: string) {
    try {
      await action();
      await router.refresh();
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
              <TrashIcon weight="fill" />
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
            <FolderSimpleIcon weight="fill" />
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
                    () => restoreProject({ projectId: project.id }),
                    `Restored ${project.name}`,
                    "Couldn’t restore the project",
                  )
                }
                onPurge={() =>
                  run(
                    () => purgeProject({ projectId: project.id }),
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
            <GraphIcon weight="fill" />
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
                    () => restoreWorkflow({ workflowId: workflow.id }),
                    `Restored ${workflow.name}`,
                    "Couldn’t restore the workflow",
                  )
                }
                onPurge={() =>
                  run(
                    () => purgeWorkflow({ workflowId: workflow.id }),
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
