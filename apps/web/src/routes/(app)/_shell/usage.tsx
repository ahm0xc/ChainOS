import { BoltIcon as BoltBoldIcon } from "@solar-icons/react/bold/bolt";
import { CalendarIcon as CalendarBoldIcon } from "@solar-icons/react/bold/calendar";
import { ChartSquareIcon as ChartSquareBoldIcon } from "@solar-icons/react/bold/chart-square";
import { RankingIcon as RankingBoldIcon } from "@solar-icons/react/bold/ranking";
import { WorkflowIcon as WorkflowBoldIcon } from "@solar-icons/react/bold/workflow";
import { createFileRoute, redirect } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis } from "recharts";

import { Link } from "~/components/app/link";
import { PageBody, PageHeader } from "~/components/app/page";
import { runTriggerLabel } from "~/components/app/run-status";
import { formatCount, formatPrice } from "~/components/billing/plan-cards";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "~/components/ui/chart";
import type { ChartConfig } from "~/components/ui/chart";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { ProgressRing, progressTone } from "~/components/ui/progress-ring";
import { Skeleton } from "~/components/ui/skeleton";
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { getUsage } from "~/lib/billing/functions";
import type { UsageState } from "~/lib/billing/functions";
import { plans, usageWindowDays } from "~/lib/billing/plans";
import { formatDuration } from "~/lib/format";
import { streamed, useStreamed } from "~/lib/router/streamed";

export const Route = createFileRoute("/(app)/_shell/usage")({
  beforeLoad: ({ context }) => {
    if (!context.billing.enabled) throw redirect({ to: "/" });
  },
  loader: () => streamed(getUsage()),
  component: Usage,
  pendingComponent: UsagePending,
});

type Usage = Extract<UsageState, { enabled: true }>;

const dayMs = 24 * 60 * 60 * 1000;

const shortDate = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthName = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
const percentFormat = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });

const dailyConfig = {
  succeeded: { label: "Succeeded", color: "var(--status-live)" },
  failed: { label: "Failed", color: "var(--status-down)" },
  other: { label: "Other", color: "var(--fg-faint)" },
} satisfies ChartConfig;

const monthlyConfig = {
  runs: { label: "Runs", color: "var(--chart-1)" },
} satisfies ChartConfig;

function billingPeriod(now = Date.now()) {
  const date = new Date(now);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  const elapsedDays = Math.max((now - start) / dayMs, 1);
  const totalDays = (end - start) / dayMs;
  return { end, elapsedDays, totalDays, daysLeft: Math.ceil((end - now) / dayMs) };
}

function plural(count: number, one: string, many: string) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

function StatRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="not-last:border-edge-row flex items-center justify-between gap-4 py-2.5 not-last:border-b-[0.5px]">
      <span className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">{label}</span>
      <span className="text-fg-primary text-right text-[13px]/5 font-medium tracking-[-0.01em] tabular-nums">
        {children}
      </span>
    </div>
  );
}

function RunAllowance({ usage }: { usage: Usage }) {
  const plan = plans[usage.plan];
  const used = usage.runsThisMonth;
  const allowance = plan.runsPerMonth;
  const ratio = used / allowance;
  const period = billingPeriod();
  const projected = Math.round((used / period.elapsedDays) * period.totalDays);
  const over = Math.max(used - allowance, 0);

  return (
    <Tray>
      <TrayHeader>
        <ChartSquareBoldIcon />
        <TrayTitle>Runs this month</TrayTitle>
        <TrayDescription>Counts reset on the first day of each month, in UTC.</TrayDescription>
        <Badge variant="secondary">{plan.name} plan</Badge>
      </TrayHeader>
      <TrayPanel className="flex-col items-center gap-8 p-6 sm:flex-row sm:gap-10 sm:px-8">
        <ProgressRing value={used} max={allowance} size={176} thickness={14}>
          <span className="text-fg-primary text-[30px]/9 font-medium tracking-[-0.025em] tabular-nums">
            {percentFormat.format(ratio)}
          </span>
          <span className="text-fg-muted text-[12px]/4">of runs used</span>
        </ProgressRing>
        <div className="flex w-full min-w-0 grow flex-col">
          <div className="flex items-baseline gap-1.5 pb-3">
            <span className="text-fg-primary text-[24px]/8 font-medium tracking-[-0.02em] tabular-nums">
              {formatCount(used)}
            </span>
            <span className="text-fg-tertiary text-[13px]/5 tabular-nums">
              of {formatCount(allowance)} runs
            </span>
          </div>
          <StatRow label="Remaining">{formatCount(Math.max(allowance - used, 0))}</StatRow>
          <StatRow label="Resets">
            <span suppressHydrationWarning>
              {shortDate.format(period.end)}, in {plural(period.daysLeft, "day", "days")}
            </span>
          </StatRow>
          <StatRow label="At this pace">
            <span suppressHydrationWarning>{formatCount(projected)} runs by month end</span>
          </StatRow>
          {plan.overagePerThousand === null ? (
            <StatRow label="At the limit">Runs stop until next month</StatRow>
          ) : (
            <StatRow label="Past your allowance">
              {over > 0
                ? `${formatCount(over)} runs, about ${formatPrice((over / 1000) * plan.overagePerThousand)}`
                : `${formatPrice(plan.overagePerThousand)} per 1,000 runs`}
            </StatRow>
          )}
        </div>
      </TrayPanel>
    </Tray>
  );
}

function RingCard({
  label,
  value,
  max,
  center,
  detail,
  tone,
}: {
  label: string;
  value: number;
  max: number;
  center: string;
  detail: string;
  tone?: "default" | "warning" | "destructive" | "muted";
}) {
  return (
    <Card size="sm">
      <CardContent className="flex items-center gap-4">
        <ProgressRing value={value} max={max} size={64} thickness={6} tone={tone}>
          <span className="text-fg-primary text-[12px]/4 font-medium tabular-nums">{center}</span>
        </ProgressRing>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-fg-muted text-[12px]/4 font-medium">{label}</span>
          <span className="text-fg-primary truncate text-[15px]/5 font-medium tracking-[-0.01em] tabular-nums">
            {detail}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

function LimitRings({ usage }: { usage: Usage }) {
  const plan = plans[usage.plan];
  const { details } = usage;
  const finished = details.statuses.success + details.statuses.error;
  const successRate = finished > 0 ? details.statuses.success / finished : null;
  const workflowLimit = plan.activeWorkflows;

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <RingCard
        label="Active workflows"
        value={details.activeWorkflows}
        max={workflowLimit ?? Math.max(details.activeWorkflows, 1)}
        tone={
          workflowLimit === null ? "default" : progressTone(details.activeWorkflows / workflowLimit)
        }
        center={
          workflowLimit === null
            ? "∞"
            : percentFormat.format(details.activeWorkflows / workflowLimit)
        }
        detail={
          workflowLimit === null
            ? `${formatCount(details.activeWorkflows)} of unlimited`
            : `${formatCount(details.activeWorkflows)} of ${formatCount(workflowLimit)}`
        }
      />
      <RingCard
        label="Running now"
        value={details.runningNow}
        max={plan.concurrentRuns}
        center={`${formatCount(details.runningNow)}/${formatCount(plan.concurrentRuns)}`}
        detail={`${plural(plan.concurrentRuns, "slot", "slots")} at once`}
      />
      <RingCard
        label={`Success rate, last ${usageWindowDays} days`}
        value={successRate ?? 0}
        max={1}
        tone={successRate !== null && successRate < 0.9 ? "warning" : "default"}
        center={successRate === null ? "—" : percentFormat.format(successRate)}
        detail={`${plural(finished, "finished run", "finished runs")}`}
      />
    </div>
  );
}

function SummaryCards({ usage }: { usage: Usage }) {
  const { details } = usage;
  const stats = [
    { label: `Runs, last ${usageWindowDays} days`, value: formatCount(details.windowRuns) },
    { label: "Succeeded", value: formatCount(details.statuses.success) },
    { label: "Failed", value: formatCount(details.statuses.error) },
    { label: "Average duration", value: formatDuration(details.averageDurationMs) },
  ];

  return (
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
  );
}

function NoRuns({ description }: { description: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ChartSquareBoldIcon />
        </EmptyMedia>
        <EmptyTitle>No runs yet</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function DailyRunsChart({ usage }: { usage: Usage }) {
  const historyDays = plans[usage.plan].runHistoryDays;
  const description =
    historyDays < usageWindowDays
      ? `Your plan keeps ${plural(historyDays, "day", "days")} of run history.`
      : `The last ${usageWindowDays} days, in UTC.`;

  return (
    <Tray>
      <TrayHeader>
        <CalendarBoldIcon />
        <TrayTitle>Runs per day</TrayTitle>
        <TrayDescription>{description}</TrayDescription>
      </TrayHeader>
      <TrayPanel className="p-4">
        {usage.details.windowRuns === 0 ? (
          <NoRuns description="Daily runs show up here once a workflow starts." />
        ) : (
          <ChartContainer config={dailyConfig} className="aspect-auto h-[220px] w-full">
            <BarChart data={usage.details.daily} margin={{ left: 0, right: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                minTickGap={24}
                tickFormatter={(day: string) => shortDate.format(new Date(day))}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, payload) => {
                      const day = payload[0]?.payload?.day;
                      return typeof day === "string" ? shortDate.format(new Date(day)) : null;
                    }}
                  />
                }
              />
              <Bar dataKey="succeeded" stackId="runs" fill="var(--color-succeeded)" />
              <Bar dataKey="failed" stackId="runs" fill="var(--color-failed)" />
              <Bar dataKey="other" stackId="runs" fill="var(--color-other)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ChartContainer>
        )}
      </TrayPanel>
    </Tray>
  );
}

function MonthlyRunsChart({ usage }: { usage: Usage }) {
  const allowance = plans[usage.plan].runsPerMonth;
  const highest = Math.max(...usage.details.months.map((month) => month.runs));

  return (
    <Tray>
      <TrayHeader>
        <ChartSquareBoldIcon />
        <TrayTitle>Runs per month</TrayTitle>
        <TrayDescription>Billed runs over the last six months.</TrayDescription>
      </TrayHeader>
      <TrayPanel className="p-4">
        <ChartContainer config={monthlyConfig} className="aspect-auto h-[220px] w-full">
          <BarChart data={usage.details.months} margin={{ left: 0, right: 0, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="period"
              tickLine={false}
              axisLine={false}
              tickFormatter={(period: string) => monthName.format(new Date(`${period}-01`))}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) => {
                    const period = payload[0]?.payload?.period;
                    return typeof period === "string"
                      ? monthName.format(new Date(`${period}-01`))
                      : null;
                  }}
                />
              }
            />
            {highest >= allowance * 0.5 && (
              <ReferenceLine y={allowance} strokeDasharray="4 4" ifOverflow="extendDomain" />
            )}
            <Bar dataKey="runs" fill="var(--color-runs)" radius={4} />
          </BarChart>
        </ChartContainer>
      </TrayPanel>
    </Tray>
  );
}

function TriggerBreakdown({ usage }: { usage: Usage }) {
  const { triggers, windowRuns } = usage.details;

  return (
    <Tray>
      <TrayHeader>
        <BoltBoldIcon />
        <TrayTitle>How runs start</TrayTitle>
        <TrayDescription>Last {usageWindowDays} days.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {triggers.length === 0 ? (
          <NoRuns description="See which triggers start your workflows most." />
        ) : (
          triggers.map((row) => (
            <TrayRow key={row.trigger} className="gap-2 py-3">
              <div className="flex items-center justify-between gap-4">
                <span className="text-fg-secondary text-[13px]/5 tracking-[-0.005em]">
                  {runTriggerLabel(row.trigger)}
                </span>
                <span className="text-fg-primary text-[13px]/5 font-medium tabular-nums">
                  {formatCount(row.runs)}
                  <span className="text-fg-muted ml-1.5 font-normal">
                    {percentFormat.format(row.runs / windowRuns)}
                  </span>
                </span>
              </div>
              <div className="bg-surface-segment-track h-1.5 overflow-hidden rounded-full">
                <div
                  className="bg-primary h-full rounded-full"
                  style={{ width: `${(row.runs / windowRuns) * 100}%` }}
                />
              </div>
            </TrayRow>
          ))
        )}
      </TrayPanel>
    </Tray>
  );
}

function BusiestWorkflows({ usage }: { usage: Usage }) {
  const { topWorkflows } = usage.details;

  return (
    <Tray>
      <TrayHeader>
        <RankingBoldIcon />
        <TrayTitle>Busiest workflows</TrayTitle>
        <TrayDescription>Last {usageWindowDays} days.</TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {topWorkflows.length === 0 ? (
          <NoRuns description="The workflows that run most will be listed here." />
        ) : (
          topWorkflows.map((row) => (
            <TrayRow key={row.id} className="flex-row items-center gap-3 py-3">
              <WorkflowBoldIcon className="text-fg-muted size-4 shrink-0" />
              <Link
                to="/p/$projectSlug/$workflowId"
                params={{ projectSlug: row.projectSlug, workflowId: row.id }}
                className="text-fg-secondary hover:text-fg-primary min-w-0 grow truncate text-[13px]/5 tracking-[-0.005em] transition-colors duration-150"
              >
                {row.name}
              </Link>
              {row.failed > 0 && (
                <Badge variant="destructive">{formatCount(row.failed)} failed</Badge>
              )}
              <span className="text-fg-primary shrink-0 text-[13px]/5 font-medium tabular-nums">
                {plural(row.runs, "run", "runs")}
              </span>
            </TrayRow>
          ))
        )}
      </TrayPanel>
    </Tray>
  );
}

function UsageHeader({ isPaid }: { isPaid?: boolean }) {
  return (
    <PageHeader title="Usage">
      <Button
        variant={isPaid === false ? "default" : "secondary"}
        size="sm"
        nativeButton={false}
        render={<Link to="/settings/billing" />}
      >
        {isPaid === false ? "Upgrade plan" : "Billing"}
      </Button>
    </PageHeader>
  );
}

function Usage() {
  const usage = useStreamed(Route.useLoaderData());
  if (!usage.enabled) return null;

  return (
    <>
      <UsageHeader isPaid={usage.plan !== "free"} />
      <PageBody>
        <RunAllowance usage={usage} />
        <LimitRings usage={usage} />
        <SummaryCards usage={usage} />
        <DailyRunsChart usage={usage} />
        <div className="grid gap-4 lg:grid-cols-2">
          <TriggerBreakdown usage={usage} />
          <BusiestWorkflows usage={usage} />
        </div>
        <MonthlyRunsChart usage={usage} />
      </PageBody>
    </>
  );
}

function UsagePending() {
  return (
    <>
      <UsageHeader />
      <PageBody>
        <Tray>
          <TrayHeader>
            <Skeleton className="size-[15px] rounded-[4px]" />
            <Skeleton className="h-3 w-28" />
          </TrayHeader>
          <TrayPanel className="flex-col items-center gap-8 p-6 sm:flex-row sm:gap-10 sm:px-8">
            <Skeleton className="size-[176px] shrink-0 rounded-full" />
            <div className="flex w-full flex-col gap-4">
              <Skeleton className="h-6 w-40" />
              {Array.from({ length: 4 }, (_, row) => (
                <div key={row} className="flex justify-between">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-3 w-32" />
                </div>
              ))}
            </div>
          </TrayPanel>
        </Tray>
        <div className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Card key={index} size="sm">
              <CardContent className="flex items-center gap-4">
                <Skeleton className="size-16 shrink-0 rounded-full" />
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-4 w-16" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Card key={index} size="sm">
              <CardContent className="flex flex-col gap-1">
                <Skeleton className="my-0.5 h-3 w-20" />
                <Skeleton className="my-1.5 h-4 w-9" />
              </CardContent>
            </Card>
          ))}
        </div>
        <Tray>
          <TrayHeader>
            <Skeleton className="size-[15px] rounded-[4px]" />
            <Skeleton className="h-3 w-24" />
          </TrayHeader>
          <TrayPanel className="p-4">
            <Skeleton className="h-[220px] w-full" />
          </TrayPanel>
        </Tray>
      </PageBody>
    </>
  );
}
