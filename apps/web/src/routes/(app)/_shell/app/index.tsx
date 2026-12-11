import { Link, createFileRoute, getRouteApi } from '@tanstack/react-router'
import { GraphIcon, PlayIcon } from '@phosphor-icons/react'

import { NewWorkflowButton } from '~/components/app/new-workflow-button'
import { PageBody, PageHeader } from '~/components/app/page'
import { RunsTable } from '~/components/app/runs-table'
import { WorkflowsTable } from '~/components/app/workflows-table'
import { Button } from '~/components/ui/button'
import { Card, CardContent } from '~/components/ui/card'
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
import { getOverview } from '~/lib/overview/functions'
import { listRuns } from '~/lib/runs/functions'
import { listWorkflows } from '~/lib/workflows/functions'

const shellRoute = getRouteApi('/(app)/_shell')

export const Route = createFileRoute('/(app)/_shell/app/')({
  loader: async () => {
    const [overview, runs, workflows] = await Promise.all([
      getOverview(),
      listRuns({ data: {} }),
      listWorkflows({ data: {} }),
    ])
    return {
      overview,
      runs: runs.runs.slice(0, 8),
      workflows: workflows.slice(0, 6),
    }
  },
  component: Overview,
})

function Overview() {
  const { overview, runs, workflows } = Route.useLoaderData()
  const projects = shellRoute.useLoaderData()

  const stats = [
    { label: 'Workflows', value: overview.workflows },
    { label: 'Active', value: overview.activeWorkflows },
    { label: 'Runs in the last 24 hours', value: overview.runsToday },
    { label: 'Failed in the last 24 hours', value: overview.failedToday },
  ]

  return (
    <>
      <PageHeader title="Overview">
        <NewWorkflowButton projects={projects} />
      </PageHeader>
      <PageBody>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {stats.map((stat) => (
            <Card key={stat.label} size="sm">
              <CardContent className="flex flex-col gap-1">
                <span className="text-[12px]/4 font-medium text-fg-muted">
                  {stat.label}
                </span>
                <span className="text-[20px]/7 font-medium tracking-[-0.015em] text-fg-primary tabular-nums">
                  {stat.value}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>

        <Tray>
          <TrayHeader>
            <PlayIcon weight="fill" />
            <TrayTitle>Recent runs</TrayTitle>
            <TrayDescription>The latest across every project.</TrayDescription>
            <Button
              variant="secondary"
              size="sm"
              nativeButton={false}
              render={<Link to="/app/runs" />}
            >
              All runs
            </Button>
          </TrayHeader>
          <TrayPanel>
            {runs.length > 0 ? (
              <RunsTable runs={runs} showProject />
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PlayIcon weight="fill" />
                  </EmptyMedia>
                  <EmptyTitle>No runs yet</EmptyTitle>
                  <EmptyDescription>
                    Runs show up here as soon as a workflow is started by hand
                    or by a webhook.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </TrayPanel>
        </Tray>

        <Tray>
          <TrayHeader>
            <GraphIcon weight="fill" />
            <TrayTitle>Recently edited</TrayTitle>
            <TrayDescription>Pick up where you left off.</TrayDescription>
            <Button
              variant="secondary"
              size="sm"
              nativeButton={false}
              render={<Link to="/app/workflows" />}
            >
              All workflows
            </Button>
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
