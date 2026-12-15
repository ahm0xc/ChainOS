import { Link, useRouter } from "@tanstack/react-router";
import { useState, useTransition } from "react";

import { notifyError } from "~/components/app/notify";
import { RunStatusBadge, runTriggerLabel } from "~/components/app/run-status";
import { TimeAgo } from "~/components/app/time-ago";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import type { RunStatus } from "~/lib/db/schema";
import { durationOf, formatDuration } from "~/lib/format";
import { listRuns } from "~/lib/runs/functions";

export type RunsPage = Awaited<ReturnType<typeof listRuns>>;
export type RunRow = RunsPage["runs"][number];

export type RunFilters = {
  projectSlug?: string;
  workflowId?: string;
  status?: RunStatus;
};

const skeletonNameWidths = ["w-40", "w-28", "w-36", "w-32", "w-44", "w-24"];

function RunsTableHead({ showProject }: { showProject: boolean }) {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Status</TableHead>
        <TableHead>Workflow</TableHead>
        {showProject && <TableHead>Project</TableHead>}
        <TableHead>Trigger</TableHead>
        <TableHead>Started</TableHead>
        <TableHead className="text-right">Duration</TableHead>
      </TableRow>
    </TableHeader>
  );
}

export function RunsTableSkeleton({
  rows = 8,
  showProject = false,
}: {
  rows?: number;
  showProject?: boolean;
}) {
  return (
    <Table>
      <RunsTableHead showProject={showProject} />
      <TableBody>
        {Array.from({ length: rows }, (_, index) => (
          <TableRow key={index} className="hover:bg-transparent">
            <TableCell>
              <Skeleton className="h-[22px] w-[76px] rounded-[6px]" />
            </TableCell>
            <TableCell>
              <Skeleton
                className={`h-3 ${skeletonNameWidths[index % skeletonNameWidths.length]}`}
              />
            </TableCell>
            {showProject && (
              <TableCell>
                <Skeleton className="h-3 w-24" />
              </TableCell>
            )}
            <TableCell>
              <Skeleton className="h-3 w-16" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-3 w-20" />
            </TableCell>
            <TableCell>
              <Skeleton className="ml-auto h-3 w-10" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function RunsTable({
  runs,
  showProject = false,
}: {
  runs: RunRow[];
  showProject?: boolean;
}) {
  const router = useRouter();

  return (
    <Table>
      <RunsTableHead showProject={showProject} />
      <TableBody>
        {runs.map((run) => {
          const params = {
            projectSlug: run.projectSlug,
            workflowId: run.workflowId,
            runId: run.id,
          };
          return (
            <TableRow
              key={run.id}
              className="cursor-pointer"
              onClick={() =>
                router.navigate({
                  to: "/p/$projectSlug/$workflowId/runs/$runId",
                  params,
                })
              }
            >
              <TableCell>
                <RunStatusBadge status={run.status} />
              </TableCell>
              <TableCell className="text-fg-primary max-w-[320px] truncate font-medium">
                <Link
                  to="/p/$projectSlug/$workflowId/runs/$runId"
                  params={params}
                  className="focus-visible:outline-ring rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                  onClick={(event) => event.stopPropagation()}
                >
                  {run.workflowName}
                </Link>
              </TableCell>
              {showProject && <TableCell>{run.projectName}</TableCell>}
              <TableCell>{runTriggerLabel(run.trigger)}</TableCell>
              <TableCell className="text-fg-tertiary">
                <TimeAgo timestamp={run.startedAt ?? run.createdAt} />
              </TableCell>
              <TableCell className="text-right font-mono text-[12px]/5 tabular-nums">
                {formatDuration(durationOf(run.startedAt, run.finishedAt))}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function PagedRunsTable({
  firstPage,
  filters,
  showProject = false,
}: {
  firstPage: RunsPage;
  filters: RunFilters;
  showProject?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [more, setMore] = useState({
    source: firstPage,
    runs: [] as RunRow[],
    nextCursor: firstPage.nextCursor,
  });

  if (more.source !== firstPage) {
    setMore({ source: firstPage, runs: [], nextCursor: firstPage.nextCursor });
  }

  function loadMore() {
    const cursor = more.nextCursor;
    if (!cursor) return;
    startTransition(async () => {
      try {
        const page = await listRuns({ data: { ...filters, cursor } });
        setMore((current) =>
          current.source === firstPage
            ? {
                source: firstPage,
                runs: [...current.runs, ...page.runs],
                nextCursor: page.nextCursor,
              }
            : current,
        );
      } catch (error) {
        notifyError("Couldn’t load more runs", error);
      }
    });
  }

  return (
    <>
      <RunsTable runs={[...firstPage.runs, ...more.runs]} showProject={showProject} />
      {more.nextCursor && (
        <div className="border-edge-row bg-surface-card-footer flex justify-center border-t-[0.5px] py-2.5">
          <Button variant="secondary" size="sm" disabled={pending} onClick={loadMore}>
            {pending && <Spinner className="text-current" />}
            Load more
          </Button>
        </div>
      )}
    </>
  );
}
