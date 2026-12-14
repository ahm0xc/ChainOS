import { Link, useRouter } from "@hamur/adapter-react";
import { ArrowSquareOutIcon, DotsThreeIcon, TrashIcon } from "@phosphor-icons/react";
import type { MouseEvent } from "react";

import { notifyError, notifySuccess } from "#app/components/app/notify";
import { RunStatusBadge } from "#app/components/app/run-status";
import { TimeAgo } from "#app/components/app/time-ago";
import { WorkflowStateBadge } from "#app/components/app/workflow-state";
import { Button } from "#app/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#app/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#app/components/ui/table";
import { trashWorkflow } from "#server";
import type { listWorkflows } from "#server";

export type WorkflowRow = Awaited<ReturnType<typeof listWorkflows>>[number];

export function WorkflowsTable({
  workflows,
  showProject = false,
}: {
  workflows: WorkflowRow[];
  showProject?: boolean;
}) {
  const router = useRouter();

  function open(workflow: WorkflowRow) {
    void router.navigate(`/p/${workflow.projectSlug}/${workflow.id}`);
  }

  async function moveToTrash(workflow: WorkflowRow) {
    try {
      await trashWorkflow({ workflowId: workflow.id });
      await router.refresh();
      notifySuccess(
        `Moved ${workflow.name} to the trash`,
        "Its webhooks are off. Restore it from the trash to use it again.",
      );
    } catch (error) {
      notifyError("Couldn’t move the workflow to the trash", error);
    }
  }

  return (
    <Table>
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
      <TableBody>
        {workflows.map((workflow) => (
          <TableRow key={workflow.id} className="cursor-pointer" onClick={() => open(workflow)}>
            <TableCell className="text-fg-primary max-w-[320px] truncate font-medium">
              <Link
                to={`/p/${workflow.projectSlug}/${workflow.id}`}
                className="focus-visible:outline-ring rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                onClick={(event: MouseEvent<HTMLAnchorElement>) => event.stopPropagation()}
              >
                {workflow.name}
              </Link>
            </TableCell>
            {showProject && <TableCell>{workflow.projectName}</TableCell>}
            <TableCell>
              <WorkflowStateBadge isActive={workflow.isActive} isPublished={workflow.isPublished} />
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
                  <DotsThreeIcon weight="bold" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => open(workflow)}>
                    <ArrowSquareOutIcon />
                    Open
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => moveToTrash(workflow)}>
                    <TrashIcon />
                    Move to trash
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
