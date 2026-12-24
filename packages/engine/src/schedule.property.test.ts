import { expect, test } from "bun:test";

import { hourSteps, minuteSteps } from "./plugins/core/schemas.ts";
import { nextRunsOf, pollIntervalOf, pollScheduleOf, scheduleOf } from "./schedule.ts";

const from = new Date("2026-02-27T21:37:12Z");
const minute = 60_000;

function gapsOf(cron: string, count: number) {
  const runs = nextRunsOf({ cron, timezone: "UTC" }, from, count);
  return runs.slice(1).map((run, index) => run.getTime() - runs[index]!.getTime());
}

test("a poll never runs less often than asked and is evenly spaced, for every interval up to two days", () => {
  const checked = new Set<string>();
  let previous = 0;
  for (let asked = 1; asked <= 2 * 24 * 60; asked++) {
    const interval = pollIntervalOf(asked);
    expect(interval).toBeLessThanOrEqual(asked);
    expect(interval).toBeGreaterThanOrEqual(previous);
    expect((24 * 60) % interval).toBe(0);
    previous = interval;
    const { cron } = pollScheduleOf(asked);
    if (checked.has(cron)) continue;
    checked.add(cron);
    const amount = Math.min(200, Math.ceil((2 * 24 * 60) / interval) + 1);
    expect(new Set(gapsOf(cron, amount))).toEqual(new Set([interval * minute]));
  }
});

test("every minute and hour step in the editor runs exactly that far apart", () => {
  for (const everyMinutes of minuteSteps) {
    const { cron } = scheduleOf({ frequency: "minutes", everyMinutes });
    expect(new Set(gapsOf(cron, 200))).toEqual(new Set([Number(everyMinutes) * minute]));
  }
  for (const everyHours of hourSteps) {
    for (let at = 0; at < 60; at += 7) {
      const { cron } = scheduleOf({ frequency: "hours", everyHours, minute: String(at) });
      const runs = nextRunsOf({ cron, timezone: "UTC" }, from, 30);
      expect(runs.every((run) => run.getUTCMinutes() === at)).toBe(true);
      expect(new Set(gapsOf(cron, 30))).toEqual(new Set([Number(everyHours) * 60 * minute]));
    }
  }
});

test("every time of day and weekday runs at that time on that day", () => {
  for (let hour = 0; hour < 24; hour++) {
    for (let at = 0; at < 60; at++) {
      const time = `${String(hour).padStart(2, "0")}:${String(at).padStart(2, "0")}`;
      const weekday = String((hour + at) % 7);
      const daily = nextRunsOf(scheduleOf({ frequency: "days", time }), from, 1)[0]!;
      const weekly = nextRunsOf(scheduleOf({ frequency: "weeks", time, weekday }), from, 1)[0]!;
      for (const run of [daily, weekly]) expect(run.toISOString()).toContain(`T${time}:00`);
      expect(String(weekly.getUTCDay())).toBe(weekday);
    }
  }
});
