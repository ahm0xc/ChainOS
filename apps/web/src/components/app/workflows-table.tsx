import { Link, useRouter } from '@tanstack/react-router'
import {
  ArrowSquareOutIcon,
  DotsThreeIcon,
  TrashIcon,
} from '@phosphor-icons/react'

import { notifyError, notifySuccess } from '~/components/app/notify'
import { RunStatusBadge } from '~/components/app/run-status'
import { TimeAgo } from '~/components/app/time-ago'
import { WorkflowStateBadge } from '~/components/app/workflow-state'
import { Button } from '~/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import { trashWorkflow } from '~/lib/workflows/functions'
import type { listWorkflows } from '~/lib/workflows/functions'

export type WorkflowRow = Awaited<ReturnType<typeof listWorkflows>>[number]

export function WorkflowsTable({
  workflows,
  showProject = false,
}: {
  workflows: WorkflowRow[]
  showProject?: boolean
}) {
  const router = useRouter()

  function open(workflow: WorkflowRow) {
    void router.navigate({
      to: '/p/$projectSlug/$workflowId',
      params: { projectSlug: workflow.projectSlug, workflowId: workflow.id },
    })
  }

  async function moveToTrash(workflow: WorkflowRow) {
    try {
      await trashWorkflow({ data: { workflowId: workflow.id } })
      await router.invalidate()
      notifySuccess(
        `Moved ${workflow.name} to the trash`,
        'Its webhooks are off. Restore it from the trash to use it again.',
      )
    } catch (error) {
      notifyError('Couldn’t move the workflow to the trash', error)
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
          <TableRow
            key={workflow.id}
            className="cursor-pointer"
            onClick={() => open(workflow)}
          >
            <TableCell className="max-w-[320px] truncate font-medium text-fg-primary">
              <Link
                to="/p/$projectSlug/$workflowId"
                params={{
                  projectSlug: workflow.projectSlug,
                  workflowId: workflow.id,
                }}
                className="rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onClick={(event) => event.stopPropagation()}
              >
                {workflow.name}
              </Link>
            </TableCell>
            {showProject && <TableCell>{workflow.projectName}</TableCell>}
            <TableCell>
              <WorkflowStateBadge
                isActive={workflow.isActive}
                isPublished={workflow.isPublished}
              />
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
            <TableCell
              className="py-0 text-right"
              onClick={(event) => event.stopPropagation()}
            >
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
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => moveToTrash(workflow)}
                  >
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
  )
}
