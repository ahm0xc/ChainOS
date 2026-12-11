import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { GraphIcon } from '@phosphor-icons/react'

import { NewWorkflowButton } from '~/components/app/new-workflow-button'
import { PageBody } from '~/components/app/page'
import { WorkflowsTable } from '~/components/app/workflows-table'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '~/components/ui/empty'
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayTitle,
} from '~/components/ui/tray'
import { listWorkflows } from '~/lib/workflows/functions'

const projectRoute = getRouteApi('/(app)/_shell/p/$projectSlug')

export const Route = createFileRoute('/(app)/_shell/p/$projectSlug/')({
  loader: ({ params }) =>
    listWorkflows({ data: { projectSlug: params.projectSlug } }),
  component: ProjectWorkflows,
})

function ProjectWorkflows() {
  const workflows = Route.useLoaderData()
  const project = projectRoute.useLoaderData()

  return (
    <PageBody>
      <Tray>
        <TrayHeader>
          <GraphIcon weight="fill" />
          <TrayTitle>Workflows</TrayTitle>
          <TrayDescription>
            {workflows.length === 1
              ? '1 workflow in this project'
              : `${workflows.length} workflows in this project`}
          </TrayDescription>
          <NewWorkflowButton project={project} size="sm" />
        </TrayHeader>
        <TrayPanel>
          {workflows.length > 0 ? (
            <WorkflowsTable workflows={workflows} />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <GraphIcon weight="fill" />
                </EmptyMedia>
                <EmptyTitle>No workflows in {project.name} yet</EmptyTitle>
                <EmptyDescription>
                  Create one with New workflow, then add a trigger to start it.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </TrayPanel>
      </Tray>
    </PageBody>
  )
}
