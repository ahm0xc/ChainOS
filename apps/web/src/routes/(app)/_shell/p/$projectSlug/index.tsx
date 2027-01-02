import { WorkflowIcon as WorkflowBoldIcon } from "@solar-icons/react/bold/workflow";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";

import { NewWorkflowButton } from "~/components/app/new-workflow-button";
import { PageBody } from "~/components/app/page";
import { WorkflowsTable, WorkflowsTableSkeleton } from "~/components/app/workflows-table";
import type { WorkflowRow } from "~/components/app/workflows-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import type { getProject } from "~/lib/projects/functions";
import { streamed, useStreamed } from "~/lib/router/streamed";
import { listWorkflows } from "~/lib/workflows/functions";

const projectRoute = getRouteApi("/(app)/_shell/p/$projectSlug");

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/")({
  loader: ({ params }) => streamed(listWorkflows({ data: { projectSlug: params.projectSlug } })),
  component: ProjectWorkflows,
  pendingComponent: ProjectWorkflowsPending,
});

function ProjectWorkflowsPage({
  workflows,
  project,
}: {
  workflows?: WorkflowRow[];
  project?: Awaited<ReturnType<typeof getProject>>;
}) {
  return (
    <PageBody>
      <Tray>
        <TrayHeader>
          <WorkflowBoldIcon />
          <TrayTitle>Workflows</TrayTitle>
          {workflows ? (
            <TrayDescription>
              {workflows.length === 1
                ? "1 workflow in this project"
                : `${workflows.length} workflows in this project`}
            </TrayDescription>
          ) : (
            <div className="min-w-0 grow">
              <Skeleton className="h-3 w-40" />
            </div>
          )}
          <NewWorkflowButton project={project} size="sm" />
        </TrayHeader>
        <TrayPanel>
          {!workflows && <WorkflowsTableSkeleton rows={6} />}
          {workflows && workflows.length > 0 && <WorkflowsTable workflows={workflows} />}
          {workflows?.length === 0 && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <WorkflowBoldIcon />
                </EmptyMedia>
                <EmptyTitle>
                  {project ? `No workflows in ${project.name} yet` : "No workflows yet"}
                </EmptyTitle>
                <EmptyDescription>
                  Create one with New workflow, then add a trigger to start it.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </TrayPanel>
      </Tray>
    </PageBody>
  );
}

function ProjectWorkflows() {
  const workflows = useStreamed(Route.useLoaderData());
  const project = projectRoute.useLoaderData();

  return <ProjectWorkflowsPage workflows={workflows} project={project} />;
}

function ProjectWorkflowsPending() {
  return <ProjectWorkflowsPage />;
}
