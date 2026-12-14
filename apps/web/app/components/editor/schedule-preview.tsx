import type { JsonValue } from "@repo/engine/graph";
import { nextRunsOf, scheduleOf } from "@repo/engine/schedule";

import { CodeBlock, CodeBlockContent, CodeBlockLine } from "#app/components/ui/code-block";
import { FieldError } from "#app/components/ui/field";

function upcomingOf(config: Record<string, JsonValue>) {
  try {
    const schedule = scheduleOf(config);
    return { schedule, runs: nextRunsOf(schedule, new Date(), 3), error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The schedule is not valid.";
    return { schedule: null, runs: [], error: message };
  }
}

export function SchedulePreview({ config }: { config: Record<string, JsonValue> }) {
  const { schedule, runs, error } = upcomingOf(config);

  if (!schedule) return <FieldError>{error}</FieldError>;

  const format = new Intl.DateTimeFormat("en", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: schedule.timezone,
  });

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
        Next runs
      </span>
      <CodeBlock size="sm">
        <CodeBlockContent>
          {runs.map((run) => (
            <CodeBlockLine key={run.getTime()}>{format.format(run)}</CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlock>
      <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
        Cron <span className="font-mono">{schedule.cron}</span> in {schedule.timezone}. Runs only
        while the workflow is published and turned on, so publish again after changing it.
      </span>
    </div>
  );
}
