import { Link, useRouter } from "@hamur/adapter-react";
import { useState, useTransition } from "react";
import type { MouseEvent } from "react";

import { notifyError } from "#app/components/app/notify";
import { RunStatusBadge, runTriggerLabel } from "#app/components/app/run-status";
import { TimeAgo } from "#app/components/app/time-ago";
import { Button } from "#app/components/ui/button";
import { Spinner } from "#app/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#app/components/ui/table";
import { listRuns } from "#server";
import { durationOf, formatDuration } from "#shared/format.ts";

import type { RunStatus } from "../../../server/db/schema";

export type RunsPage = Awaited<ReturnType<typeof listRuns>>;
export type RunRow = RunsPage["runs"][number];

export type RunFilters = {
  projectSlug?: string;
  workflowId?: string;
  status?: RunStatus;
};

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
      <TableBody>
        {runs.map((run) => {
          const runPath = `/p/${run.projectSlug}/${run.workflowId}/runs/${run.id}`;
          return (
            <TableRow
              key={run.id}
              className="cursor-pointer"
              onClick={() => router.navigate(runPath)}
            >
              <TableCell>
                <RunStatusBadge status={run.status} />
              </TableCell>
              <TableCell className="text-fg-primary max-w-[320px] truncate font-medium">
                <Link
                  to={runPath}
                  className="focus-visible:outline-ring rounded-[4px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                  onClick={(event: MouseEvent<HTMLAnchorElement>) => event.stopPropagation()}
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
        const page = await listRuns({ ...filters, cursor });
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
