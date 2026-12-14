import { Link, useAsyncData } from "@hamur/adapter-react";
import { GraphIcon, PlayIcon } from "@phosphor-icons/react";

import { NewWorkflowButton } from "#app/components/app/new-workflow-button";
import { PageBody, PageHeader } from "#app/components/app/page";
import { RunsTable } from "#app/components/app/runs-table";
import { WorkflowsTable } from "#app/components/app/workflows-table";
import { Button } from "#app/components/ui/button";
import { Card, CardContent } from "#app/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#app/components/ui/empty";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "#app/components/ui/tray";
import { useLoaded } from "#app/hooks/use-loaded";
import { getOverview, listProjects, listRuns, listWorkflows } from "#server";

export default function Overview() {
  const overview = useLoaded(useAsyncData(getOverview));
  const runs = useLoaded(useAsyncData(listRuns, {})).runs.slice(0, 8);
  const workflows = useLoaded(useAsyncData(listWorkflows, {})).slice(0, 6);
  const projects = useLoaded(useAsyncData(listProjects));

  const stats = [
    { label: "Workflows", value: overview.workflows },
    { label: "Active", value: overview.activeWorkflows },
    { label: "Runs in the last 24 hours", value: overview.runsToday },
    { label: "Failed in the last 24 hours", value: overview.failedToday },
  ];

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
                <span className="text-fg-muted text-[12px]/4 font-medium">{stat.label}</span>
                <span className="text-fg-primary text-[20px]/7 font-medium tracking-[-0.015em] tabular-nums">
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
            <Button variant="secondary" size="sm" nativeButton={false} render={<Link to="/runs" />}>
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
                    Runs show up here as soon as a workflow is started by hand or by a webhook.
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
              render={<Link to="/workflows" />}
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
