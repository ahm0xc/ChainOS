import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { createFileRoute } from "@tanstack/react-router";

import { PageBody } from "~/components/app/page";
import { RunStatusFilter, RunWorkflowFilter } from "~/components/app/run-filters";
import { parseRunStatus } from "~/components/app/run-status";
import { PagedRunsTable, RunsTableSkeleton } from "~/components/app/runs-table";
import type { RunsPage } from "~/components/app/runs-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Skeleton } from "~/components/ui/skeleton";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import type { RunStatus } from "~/lib/db/schema";
import { streamed, useStreamed } from "~/lib/router/streamed";
import { listRuns } from "~/lib/runs/functions";
import { listWorkflows } from "~/lib/workflows/functions";

type RunsSearch = { status?: RunStatus; workflow?: string };

export const Route = createFileRoute("/(app)/_shell/p/$projectSlug/runs")({
  validateSearch: (search: Record<string, unknown>): RunsSearch => ({
    status: parseRunStatus(search.status),
    workflow: typeof search.workflow === "string" && search.workflow ? search.workflow : undefined,
  }),
  loaderDeps: ({ search }) => ({
    status: search.status,
    workflow: search.workflow,
  }),
  loader: ({ params, deps }) =>
    streamed(async () => {
      const [firstPage, workflows] = await Promise.all([
        listRuns({
          data: {
            projectSlug: params.projectSlug,
            workflowId: deps.workflow,
            status: deps.status,
          },
        }),
        listWorkflows({ data: { projectSlug: params.projectSlug } }),
      ]);
      return {
        firstPage,
        workflows: workflows.map((workflow) => ({
          id: workflow.id,
          name: workflow.name,
        })),
      };
    }),
  component: ProjectRuns,
  pendingComponent: ProjectRunsPending,
});

function ProjectRunsPage({
  data,
}: {
  data?: { firstPage: RunsPage; workflows: { id: string; name: string }[] };
}) {
  const { projectSlug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const filtered = Boolean(search.status || search.workflow);

  return (
    <PageBody>
      <Tray>
        <TrayHeader>
          <PlayBoldIcon />
          <TrayTitle>Runs</TrayTitle>
          <TrayDescription>Newest first.</TrayDescription>
          {data ? (
            <RunWorkflowFilter
              workflows={data.workflows}
              value={search.workflow}
              onChange={(workflow) => navigate({ search: { status: search.status, workflow } })}
            />
          ) : (
            <Skeleton className="h-7 w-[132px] shrink-0" />
          )}
          <RunStatusFilter
            value={search.status}
            onChange={(status) => navigate({ search: { status, workflow: search.workflow } })}
          />
        </TrayHeader>
        <TrayPanel>
          {!data && <RunsTableSkeleton />}
          {data && data.firstPage.runs.length > 0 && (
            <PagedRunsTable
              firstPage={data.firstPage}
              filters={{
                projectSlug,
                workflowId: search.workflow,
                status: search.status,
              }}
            />
          )}
          {data?.firstPage.runs.length === 0 && (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PlayBoldIcon />
                </EmptyMedia>
                <EmptyTitle>{filtered ? "No runs match these filters" : "No runs yet"}</EmptyTitle>
                <EmptyDescription>
                  {filtered
                    ? "Change the workflow or status filter to see more runs."
                    : "Runs show up here as soon as a workflow in this project is started by hand or by a webhook."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </TrayPanel>
      </Tray>
    </PageBody>
  );
}

function ProjectRuns() {
  const data = useStreamed(Route.useLoaderData());

  return <ProjectRunsPage data={data} />;
}

function ProjectRunsPending() {
  return <ProjectRunsPage />;
}
