import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { GraphIcon } from '@phosphor-icons/react'

import { NewWorkflowButton } from '~/components/app/new-workflow-button'
import { PageBody, PageHeader } from '~/components/app/page'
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

const shellRoute = getRouteApi('/(app)/_shell')

export const Route = createFileRoute('/(app)/_shell/app/workflows')({
  loader: () => listWorkflows({ data: {} }),
  component: Workflows,
})

function Workflows() {
  const workflows = Route.useLoaderData()
  const projects = shellRoute.useLoaderData()

  return (
    <>
      <PageHeader title="Workflows">
        <NewWorkflowButton projects={projects} />
      </PageHeader>
      <PageBody>
        <Tray>
          <TrayHeader>
            <GraphIcon weight="fill" />
            <TrayTitle>All workflows</TrayTitle>
            <TrayDescription>
              {workflows.length} across {projects.length}{' '}
              {projects.length === 1 ? 'project' : 'projects'}
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            {workflows.length > 0 ? (
              <WorkflowsTable workflows={workflows} showProject />
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <GraphIcon weight="fill" />
                  </EmptyMedia>
                  <EmptyTitle>No workflows yet</EmptyTitle>
                  <EmptyDescription>
                    Create one with New workflow, then add a trigger to start
                    it.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </TrayPanel>
        </Tray>
      </PageBody>
    </>
  )
}
