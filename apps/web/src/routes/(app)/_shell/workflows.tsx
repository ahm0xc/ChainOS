import { WorkflowIcon as WorkflowBoldIcon } from "@solar-icons/react/bold/workflow";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";

import { NewWorkflowButton } from "~/components/app/new-workflow-button";
import { PageBody, PageHeader } from "~/components/app/page";
import { WorkflowsTable, WorkflowsTableSkeleton } from "~/components/app/workflows-table";
import type { WorkflowRow } from "~/components/app/workflows-table";
import { ImportFileButton } from "~/components/templates/import-file-dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import type { listProjects } from "~/lib/projects/functions";
import { streamed, useStreamed } from "~/lib/router/streamed";
import { listWorkflows } from "~/lib/workflows/functions";

const shellRoute = getRouteApi("/(app)/_shell");

export const Route = createFileRoute("/(app)/_shell/workflows")({
  loader: () => streamed(listWorkflows({ data: {} })),
  component: Workflows,
  pendingComponent: WorkflowsPending,
});

function WorkflowsPage({
  workflows,
  projects = [],
}: {
  workflows?: WorkflowRow[];
  projects?: Awaited<ReturnType<typeof listProjects>>;
}) {
  return (
    <>
      <PageHeader title="Workflows">
        <ImportFileButton projects={projects} />
        <NewWorkflowButton projects={projects} />
      </PageHeader>
      <PageBody>
        <Tray>
          <TrayHeader>
            <WorkflowBoldIcon />
            <TrayTitle>All workflows</TrayTitle>
            {workflows ? (
              <TrayDescription>
                {workflows.length} across {projects.length}{" "}
                {projects.length === 1 ? "project" : "projects"}
              </TrayDescription>
            ) : (
              <Skeleton className="h-3 w-32" />
            )}
          </TrayHeader>
          <TrayPanel>
            {!workflows && <WorkflowsTableSkeleton showProject />}
            {workflows && workflows.length > 0 && (
              <WorkflowsTable workflows={workflows} showProject />
            )}
            {workflows?.length === 0 && (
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

function Workflows() {
  const workflows = useStreamed(Route.useLoaderData());
  const projects = shellRoute.useLoaderData();

  return <WorkflowsPage workflows={workflows} projects={projects} />;
}

function WorkflowsPending() {
  return <WorkflowsPage />;
}
