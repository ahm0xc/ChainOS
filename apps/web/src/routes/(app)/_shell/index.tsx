import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { WorkflowIcon as WorkflowBoldIcon } from "@solar-icons/react/bold/workflow";
import { Link, createFileRoute, getRouteApi } from "@tanstack/react-router";

import { NewWorkflowButton } from "~/components/app/new-workflow-button";
import { PageBody, PageHeader } from "~/components/app/page";
import { RunsTable, RunsTableSkeleton } from "~/components/app/runs-table";
import type { RunRow } from "~/components/app/runs-table";
import { WorkflowsTable, WorkflowsTableSkeleton } from "~/components/app/workflows-table";
import type { WorkflowRow } from "~/components/app/workflows-table";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import { getOverview } from "~/lib/overview/functions";
import type { listProjects } from "~/lib/projects/functions";
import { listRuns } from "~/lib/runs/functions";
import { listWorkflows } from "~/lib/workflows/functions";

const shellRoute = getRouteApi("/(app)/_shell");

export const Route = createFileRoute("/(app)/_shell/")({
  loader: async () => {
    const [overview, runs, workflows] = await Promise.all([
      getOverview(),
      listRuns({ data: {} }),
      listWorkflows({ data: {} }),
    ]);
    return {
      overview,
      runs: runs.runs.slice(0, 8),
      workflows: workflows.slice(0, 6),
    };
  },
  component: Overview,
  pendingComponent: OverviewPending,
});

const stats = [
  { key: "workflows", label: "Workflows" },
  { key: "activeWorkflows", label: "Active" },
  { key: "runsToday", label: "Runs in the last 24 hours" },
  { key: "failedToday", label: "Failed in the last 24 hours" },
] as const;

function OverviewPage({
  data,
  projects = [],
}: {
  data?: {
    overview: Awaited<ReturnType<typeof getOverview>>;
    runs: RunRow[];
    workflows: WorkflowRow[];
  };
  projects?: Awaited<ReturnType<typeof listProjects>>;
}) {
  return (
    <>
      <PageHeader title="Overview">
        <NewWorkflowButton projects={projects} />
      </PageHeader>
      <PageBody>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {stats.map((stat) => (
            <Card key={stat.key} size="sm">
              <CardContent className="flex flex-col gap-1">
                <span className="text-fg-muted text-[12px]/4 font-medium">{stat.label}</span>
                {data ? (
                  <span className="text-fg-primary text-[20px]/7 font-medium tracking-[-0.015em] tabular-nums">
                    {data.overview[stat.key]}
                  </span>
                ) : (
                  <Skeleton className="my-1.5 h-4 w-9" />
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        <Tray>
          <TrayHeader>
            <PlayBoldIcon />
            <TrayTitle>Recent runs</TrayTitle>
            <TrayDescription>The latest across every project.</TrayDescription>
            <Button variant="secondary" size="sm" nativeButton={false} render={<Link to="/runs" />}>
              All runs
            </Button>
          </TrayHeader>
          <TrayPanel>
            {!data && <RunsTableSkeleton rows={6} showProject />}
            {data && data.runs.length > 0 && <RunsTable runs={data.runs} showProject />}
            {data?.runs.length === 0 && (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PlayBoldIcon />
                  </EmptyMedia>
                  <EmptyTitle>No runs yet</EmptyTitle>
                  <EmptyDescription>
                    Runs show up here as soon as a workflow is started by hand or by a webhook.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </TrayPanel>
        </Tray>

        <Tray>
          <TrayHeader>
            <WorkflowBoldIcon />
            <TrayTitle>Recently edited</TrayTitle>
            <TrayDescription>Pick up where you left off.</TrayDescription>
            <Button
              variant="secondary"
              size="sm"
              nativeButton={false}
              render={<Link to="/workflows" />}
            >
              All workflows
            </Button>
          </TrayHeader>
          <TrayPanel>
            {!data && <WorkflowsTableSkeleton rows={4} showProject />}
            {data && data.workflows.length > 0 && (
              <WorkflowsTable workflows={data.workflows} showProject />
            )}
            {data?.workflows.length === 0 && (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <WorkflowBoldIcon />
                  </EmptyMedia>
                  <EmptyTitle>No workflows yet</EmptyTitle>
                  <EmptyDescription>
                    Create one with New workflow, then add a trigger to start it.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </TrayPanel>
        </Tray>
      </PageBody>
    </>
  );
}

function Overview() {
  const data = Route.useLoaderData();
  const projects = shellRoute.useLoaderData();

  return <OverviewPage data={data} projects={projects} />;
}

function OverviewPending() {
  return <OverviewPage />;
}
