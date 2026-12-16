import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { ArrowLeftIcon } from "@solar-icons/react/outline/arrow-left";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { Link } from "@tanstack/react-router";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

const stepWidths = ["w-36", "w-28", "w-44", "w-32", "w-40"];

export function EditorSkeleton({ projectSlug }: { projectSlug: string }) {
  return (
    <div className="bg-surface-main text-fg-secondary flex h-svh flex-col">
      <header className="border-edge bg-surface-main flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b-[0.5px] px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to the project"
            nativeButton={false}
            render={<Link to="/p/$projectSlug" params={{ projectSlug }} />}
          >
            <ArrowLeftIcon />
          </Button>
          <Skeleton className="mx-1.5 h-3 w-24" />
          <span aria-hidden className="text-fg-faint text-[13px]/5">
            /
          </span>
          <Skeleton className="mx-1.5 h-3 w-36" />
        </div>
        <div className="ms-auto flex w-full shrink-0 flex-wrap items-center justify-end gap-2 min-[760px]:w-auto min-[760px]:flex-nowrap">
          <Skeleton className="h-8 w-[72px] rounded-[8px]" />
          <Skeleton className="mx-1 h-[18px] w-[76px] rounded-full" />
          <Button variant="secondary" disabled>
            <PlayBoldIcon data-icon="inline-start" />
            Run
          </Button>
          <Button disabled>Publish</Button>
        </div>
      </header>
      <div className="bg-surface-canvas min-h-0 flex-1" />
    </div>
  );
}

export function RunReplaySkeleton({
  projectSlug,
  workflowId,
}: {
  projectSlug: string;
  workflowId: string;
}) {
  const params = { projectSlug, workflowId };

  return (
    <div className="bg-surface-main text-fg-secondary flex h-svh flex-col">
      <header className="border-edge bg-surface-main flex h-12 shrink-0 items-center gap-3 border-b-[0.5px] px-3">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to runs"
            nativeButton={false}
            render={
              <Link
                to="/p/$projectSlug/runs"
                params={{ projectSlug }}
                search={{ workflow: workflowId }}
              />
            }
          >
            <ArrowLeftIcon />
          </Button>
          <Skeleton className="mx-1.5 h-3 w-32" />
          <span aria-hidden className="text-fg-faint text-[13px]/5">
            /
          </span>
          <Skeleton className="mx-1.5 h-3 w-24" />
        </div>
        <div className="flex min-w-0 items-center gap-2.5">
          <Skeleton className="h-[22px] w-[76px] rounded-[6px]" />
          <Skeleton className="h-[22px] w-[72px] rounded-[6px]" />
          <Skeleton className="h-3 w-28 max-md:hidden" />
          <Skeleton className="h-3 w-32 max-md:hidden" />
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <Button
            nativeButton={false}
            render={<Link to="/p/$projectSlug/$workflowId" params={params} />}
          >
            <PenIcon data-icon="inline-start" />
            Open in editor
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="bg-surface-canvas min-w-0 flex-1" />
        <aside className="border-edge flex w-[440px] shrink-0 flex-col border-l-[0.5px] max-md:hidden">
          <h2 className="text-fg-primary flex h-10 shrink-0 items-center gap-2 px-4 text-[13px]/5 font-medium tracking-[-0.01em]">
            Steps
          </h2>
          <div className="flex flex-col gap-px px-1.5 pb-2">
            {stepWidths.map((width) => (
              <div key={width} className="flex h-9 items-center gap-2.5 px-2.5">
                <Skeleton className="size-4 rounded-[4px]" />
                <Skeleton className={`h-3 ${width}`} />
                <Skeleton className="ms-auto h-3 w-10" />
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
