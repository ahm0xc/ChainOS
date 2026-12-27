import { CopyIcon } from "@solar-icons/react/outline/copy";
import { MenuDotsIcon } from "@solar-icons/react/outline/menu-dots";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { RestartIcon } from "@solar-icons/react/outline/restart";
import { StopCircleIcon } from "@solar-icons/react/outline/stop-circle";
import { useRouter } from "@tanstack/react-router";
import { useState, useTransition } from "react";

import { Link } from "~/components/app/link";
import { notifyError, notifySuccess } from "~/components/app/notify";
import { RunStatusBadge, runTriggerLabel } from "~/components/app/run-status";
import { TimeAgo } from "~/components/app/time-ago";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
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
import { invalidatePage } from "~/lib/router/invalidate";
import { listRuns, replayRun, stopRun } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";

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
        <TableHead className="w-10">
          <span className="sr-only">Actions</span>
        </TableHead>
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
            <TableCell />
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RunActions({ run }: { run: RunRow }) {
  const router = useRouter();
  const params = { projectSlug: run.projectSlug, workflowId: run.workflowId };
  const running = !isFinished(run.status);

  async function replay(mode: "same" | "draft") {
    try {
      const started = await replayRun({ data: { runId: run.id, mode } });
      await router.navigate({
        to: "/p/$projectSlug/$workflowId/runs/$runId",
        params: { ...params, runId: started.runId },
      });
    } catch (error) {
      notifyError("Couldn’t replay the run", error);
    }
  }

  async function stop() {
    try {
      await stopRun({ data: { runId: run.id } });
      notifySuccess("Run stopped");
      await invalidatePage(router);
    } catch (error) {
      notifyError("Couldn’t stop the run", error);
    }
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(run.id);
      notifySuccess("Run ID copied");
    } catch (error) {
      notifyError("Couldn’t copy the run ID", error);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${run.workflowName} run`}
          />
        }
      >
        <MenuDotsIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onClick={() => replay("same")}>
          <RestartIcon />
          Replay
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => replay("draft")}>
          <RestartIcon />
          Replay on latest draft
        </DropdownMenuItem>
        {running && (
          <DropdownMenuItem onClick={stop}>
            <StopCircleIcon />
            Stop run
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => router.navigate({ to: "/p/$projectSlug/$workflowId", params })}
        >
          <PenIcon />
          Open in editor
        </DropdownMenuItem>
        <DropdownMenuItem onClick={copyId}>
          <CopyIcon />
          Copy run ID
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
              <TableCell className="py-0 text-right" onClick={(event) => event.stopPropagation()}>
                <RunActions run={run} />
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
