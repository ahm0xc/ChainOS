import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { createFileRoute } from "@tanstack/react-router";

import { PageBody, PageHeader } from "~/components/app/page";
import { RunStatusFilter } from "~/components/app/run-filters";
import { parseRunStatus } from "~/components/app/run-status";
import { PagedRunsTable, RunsTableSkeleton } from "~/components/app/runs-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "~/components/ui/tray";
import type { RunStatus } from "~/lib/db/schema";
import { streamed, useStreamed } from "~/lib/router/streamed";
import { listRuns } from "~/lib/runs/functions";

export const Route = createFileRoute("/(app)/_shell/runs")({
  validateSearch: (search: Record<string, unknown>): { status?: RunStatus } => ({
    status: parseRunStatus(search.status),
  }),
  loaderDeps: ({ search }) => ({ status: search.status }),
  loader: ({ deps }) => streamed(listRuns({ data: { status: deps.status } })),
  component: Runs,
  pendingComponent: RunsPending,
});

function RunsPage({ firstPage }: { firstPage?: Awaited<ReturnType<typeof listRuns>> }) {
  const { status } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <>
      <PageHeader title="Runs" />
      <PageBody>
        <Tray>
          <TrayHeader>
            <PlayBoldIcon />
            <TrayTitle>All runs</TrayTitle>
            <TrayDescription>Newest first, across every project.</TrayDescription>
            <RunStatusFilter
              value={status}
              onChange={(next) => navigate({ search: { status: next } })}
            />
          </TrayHeader>
          <TrayPanel>
            {!firstPage && <RunsTableSkeleton showProject />}
            {firstPage && firstPage.runs.length > 0 && (
              <PagedRunsTable firstPage={firstPage} filters={{ status }} showProject />
            )}
            {firstPage?.runs.length === 0 && (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PlayBoldIcon />
                  </EmptyMedia>
                  <EmptyTitle>{status ? "No runs with this status" : "No runs yet"}</EmptyTitle>
                  <EmptyDescription>
                    {status
                      ? "Choose another status, or All statuses to see every run."
                      : "Runs show up here as soon as a workflow is started by hand or by a webhook."}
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

function Runs() {
  const firstPage = useStreamed(Route.useLoaderData());

  return <RunsPage firstPage={firstPage} />;
}

function RunsPending() {
  return <RunsPage />;
}
