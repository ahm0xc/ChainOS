import { CopyIcon } from "@solar-icons/react/outline/copy";
import { FileDownloadIcon } from "@solar-icons/react/outline/file-download";
import { FolderIcon } from "@solar-icons/react/outline/folder";
import { MenuDotsIcon } from "@solar-icons/react/outline/menu-dots";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { SquareArrowRightUpIcon } from "@solar-icons/react/outline/square-arrow-right-up";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { UploadMinimalisticIcon } from "@solar-icons/react/outline/upload-minimalistic";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { useWorkflowExport } from "~/components/app/export-workflow";
import { Link } from "~/components/app/link";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { RenameWorkflowDialog } from "~/components/app/rename-workflow-dialog";
import { RunStatusBadge } from "~/components/app/run-status";
import { TimeAgo } from "~/components/app/time-ago";
import { TrashWorkflowDialog } from "~/components/app/trash-workflow-dialog";
import { WorkflowStateToggle } from "~/components/app/workflow-state-toggle";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { toast } from "~/components/ui/toast";
import {
  duplicateWorkflow,
  moveWorkflow,
  publishWorkflow,
  trashWorkflow,
} from "~/lib/workflows/functions";
import type { listWorkflows } from "~/lib/workflows/functions";

const shellRoute = getRouteApi("/(app)/_shell");

export type WorkflowRow = Awaited<ReturnType<typeof listWorkflows>>[number];

const skeletonNameWidths = ["w-44", "w-32", "w-40", "w-28", "w-36", "w-48"];

function WorkflowsTableHead({ showProject }: { showProject: boolean }) {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Name</TableHead>
        {showProject && <TableHead>Project</TableHead>}
        <TableHead>State</TableHead>
        <TableHead>Last run</TableHead>
        <TableHead>Updated</TableHead>
        <TableHead className="w-0">
          <span className="sr-only">Actions</span>
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

export function WorkflowsTableSkeleton({
  rows = 8,
  showProject = false,
}: {
  rows?: number;
  showProject?: boolean;
}) {
  return (
    <Table>
      <WorkflowsTableHead showProject={showProject} />
      <TableBody>
        {Array.from({ length: rows }, (_, index) => (
          <TableRow key={index} className="hover:bg-transparent">
            <TableCell>
              <Skeleton
                className={`h-3 ${skeletonNameWidths[index % skeletonNameWidths.length]}`}
              />
            </TableCell>
            {showProject && (
              <TableCell>
                <Skeleton className="h-3 w-24" />
              </TableCell>
            )}
            <TableCell>
              <Skeleton className="h-[22px] w-[68px] rounded-[6px]" />
            </TableCell>
            <TableCell>
              <span className="flex items-center gap-2">
                <Skeleton className="h-[22px] w-[76px] rounded-[6px]" />
                <Skeleton className="h-3 w-16" />
              </span>
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-20" />
            </TableCell>
            <TableCell className="py-0">
              <Skeleton className="ml-auto size-7" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function WorkflowsTable({
  workflows,
  showProject = false,
}: {
  workflows: WorkflowRow[];
  showProject?: boolean;
}) {
  const router = useRouter();
  const projects = shellRoute.useLoaderData();
  const [renaming, setRenaming] = useState<WorkflowRow | null>(null);
  const [trashing, setTrashing] = useState<WorkflowRow | null>(null);
  const [trashedIds, setTrashedIds] = useState<ReadonlySet<string>>(() => new Set());
  const visibleWorkflows = workflows.filter((item) => !trashedIds.has(item.id));
  const workflowExport = useWorkflowExport();

  function open(workflow: WorkflowRow) {
    void router.navigate({
      to: "/p/$projectSlug/$workflowId",
      params: { projectSlug: workflow.projectSlug, workflowId: workflow.id },
    });
  }

  function moveToTrash(workflow: WorkflowRow) {
    setTrashing(null);
    setTrashedIds((current) => new Set(current).add(workflow.id));
    void (async () => {
      try {
        await trashWorkflow({ data: { workflowId: workflow.id } });
        notifySuccess(
          `Moved ${workflow.name} to the trash`,
          "Its webhooks are off. Restore it from the trash to use it again.",
        );
        await router.invalidate();
      } catch (error) {
        setTrashedIds((current) => {
          const next = new Set(current);
          next.delete(workflow.id);
          return next;
        });
        notifyError("Couldn’t move the workflow to the trash", error);
      }
    })();
  }

  async function publish(workflow: WorkflowRow) {
    try {
      const result = await publishWorkflow({ data: { workflowId: workflow.id } });
      await router.invalidate();
      if (result.activationError) {
        toast.add({
          type: "warning",
          title: `Published ${workflow.name} version ${result.version}`,
          description: `The workflow is still off. ${result.activationError}`,
        });
        return;
      }
      notifySuccess(
        `Published ${workflow.name} version ${result.version}`,
        result.isActive
          ? "Webhooks now run this version."
          : "Turn the workflow on to accept webhook requests.",
      );
    } catch (error) {
      notifyError("Couldn’t publish", error);
    }
  }

  async function duplicate(workflow: WorkflowRow) {
    try {
      const copy = await duplicateWorkflow({ data: { workflowId: workflow.id } });
      await router.invalidate();
      notifySuccess(`Duplicated ${workflow.name}`, `${copy.name} is an unpublished draft.`, {
        label: "Open",
        onClick: () =>
          void router.navigate({
            to: "/p/$projectSlug/$workflowId",
            params: { projectSlug: copy.projectSlug, workflowId: copy.id },
          }),
      });
    } catch (error) {
      notifyError("Couldn’t duplicate the workflow", error);
    }
  }

  async function moveToProject(workflow: WorkflowRow, projectId: string) {
    try {
      const moved = await moveWorkflow({ data: { workflowId: workflow.id, projectId } });
      await router.invalidate();
      notifySuccess(
        `Moved ${workflow.name} to ${moved.projectName}`,
        moved.needsPublish
          ? "Its plugin and workflow connections were reset. Reconnect them, then publish and turn it on."
          : "It was turned off. Turn it back on in the new project.",
        {
          label: "Go to project",
          onClick: () =>
            void router.navigate({
              to: "/p/$projectSlug",
              params: { projectSlug: moved.projectSlug },
            }),
        },
      );
    } catch (error) {
      notifyError("Couldn’t move the workflow", error);
    }
  }

  return (
    <>
      <Table>
        <WorkflowsTableHead showProject={showProject} />
        <TableBody>
          {visibleWorkflows.map((workflow) => (
            <TableRow key={workflow.id} className="cursor-pointer" onClick={() => open(workflow)}>
              <TableCell className="text-fg-primary max-w-[320px] truncate font-medium">
                <Link
                  to="/p/$projectSlug/$workflowId"
                  params={{
                    projectSlug: workflow.projectSlug,
                    workflowId: workflow.id,
                  }}
                  prefetch="hover"
                  className="focus-visible:outline-ring rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                  onClick={(event) => event.stopPropagation()}
                >
                  {workflow.name}
                </Link>
              </TableCell>
              {showProject && <TableCell>{workflow.projectName}</TableCell>}
              <TableCell onClick={(event) => event.stopPropagation()}>
                <WorkflowStateToggle workflow={workflow} />
              </TableCell>
              <TableCell>
                {workflow.lastRunStatus ? (
                  <span className="flex items-center gap-2">
                    <RunStatusBadge status={workflow.lastRunStatus} />
                    <span className="text-fg-tertiary">
                      <TimeAgo timestamp={workflow.lastRunAt} />
                    </span>
                  </span>
                ) : (
                  <span className="text-fg-faint">Never run</span>
                )}
              </TableCell>
              <TableCell className="text-fg-tertiary">
                <TimeAgo timestamp={workflow.updatedAt} />
              </TableCell>
              <TableCell className="py-0 text-right" onClick={(event) => event.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Actions for ${workflow.name}`}
                      />
                    }
                  >
                    <MenuDotsIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onClick={() => open(workflow)}>
                      <SquareArrowRightUpIcon />
                      Open
                    </DropdownMenuItem>
                    {(!workflow.isPublished || workflow.hasUnpublishedChanges) && (
                      <DropdownMenuItem onClick={() => publish(workflow)}>
                        <UploadMinimalisticIcon />
                        Publish
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => setRenaming(workflow)}>
                      <PenIcon />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => duplicate(workflow)}>
                      <CopyIcon />
                      Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger disabled={projects.length < 2}>
                        <FolderIcon />
                        Move to project
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="w-48">
                        {projects
                          .filter((item) => item.slug !== workflow.projectSlug)
                          .map((item) => (
                            <DropdownMenuItem
                              key={item.id}
                              onClick={() => moveToProject(workflow, item.id)}
                            >
                              <span className="truncate">{item.name}</span>
                            </DropdownMenuItem>
                          ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuItem onClick={() => void workflowExport.exportWorkflow(workflow)}>
                      <FileDownloadIcon />
                      Export to file
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onClick={() => setTrashing(workflow)}>
                      <TrashBinTrashIcon />
                      Move to trash
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <RenameWorkflowDialog
        workflow={renaming}
        onOpenChange={(open) => !open && setRenaming(null)}
      />
      <TrashWorkflowDialog
        workflow={trashing}
        onOpenChange={(open) => !open && setTrashing(null)}
        onConfirm={() => trashing && moveToTrash(trashing)}
      />
      {workflowExport.dialog}
    </>
  );
}
