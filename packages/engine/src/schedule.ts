import { Cron } from "croner";
import type { z } from "zod";

import type { JsonValue } from "./graph.ts";
import { coreConfigSchemas } from "./plugins/core/schemas.ts";

export type ScheduleConfig = z.infer<typeof coreConfigSchemas.schedule_trigger>;

export type Schedule = { cron: string; timezone: string };

function minuteOf(value: string) {
  const minute = Number(value.trim());
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error("The minute past the hour must be a whole number from 0 to 59.");
  }
  return minute;
}

function timeOf(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  const hour = Number(match?.[1]);
  const minute = Number(match?.[2]);
  if (!match || hour > 23 || minute > 59) {
    throw new Error("Write the time as HH:MM in 24-hour time, for example 09:00.");
  }
  return { hour, minute };
}

export function cronOf(config: ScheduleConfig) {
  if (config.frequency === "minutes") {
    return config.everyMinutes === "1" ? "* * * * *" : `*/${config.everyMinutes} * * * *`;
  }
  if (config.frequency === "hours") {
    return `${minuteOf(config.minute)} */${config.everyHours} * * *`;
  }
  if (config.frequency === "cron") return config.cron.trim().replace(/\s+/g, " ");
  const { hour, minute } = timeOf(config.time);
  return config.frequency === "days"
    ? `${minute} ${hour} * * *`
    : `${minute} ${hour} * * ${config.weekday}`;
}

export function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const zonedNodeTypes = ["schedule_trigger", "date_time"];

export function configInZone(type: string, config: Record<string, JsonValue>, timezone: string) {
  return zonedNodeTypes.includes(type) ? { ...config, timezone } : config;
}

export function dayIn(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function cronFor(schedule: Schedule) {
  return new Cron(schedule.cron, { mode: "5-part", timezone: schedule.timezone, paused: true });
}

export function nextRunsOf(schedule: Schedule, from: Date, count: number) {
  return cronFor(schedule).nextRuns(count, from);
}

export function scheduleOf(config: Record<string, JsonValue>): Schedule {
  const parsed = coreConfigSchemas.schedule_trigger.safeParse(config);
  if (!parsed.success) throw new Error("The schedule settings are not valid.");
  const timezone = parsed.data.timezone.trim();
  if (!isTimeZone(timezone)) throw new Error(`${timezone || "An empty value"} is not a time zone.`);
  const schedule = { cron: cronOf(parsed.data), timezone };
  let next: Date | null;
  try {
    next = cronFor(schedule).nextRun();
  } catch {
    throw new Error(`${schedule.cron || "An empty value"} is not a valid cron expression.`);
  }
  if (!next) throw new Error("This schedule never comes round.");
  return schedule;
}

export function schedulePayloadOf(schedule: Schedule, scheduledAt: Date, firedAt: Date): JsonValue {
  return {
    scheduledAt: scheduledAt.toISOString(),
    firedAt: firedAt.toISOString(),
    cron: schedule.cron,
    timezone: schedule.timezone,
  };
}

const minuteSteps = [30, 20, 15, 12, 10, 6, 5, 4, 3, 2, 1];
const hourSteps = [12, 8, 6, 4, 3, 2, 1];

export function pollIntervalOf(everyMinutes: number) {
  if (everyMinutes >= 24 * 60) return 24 * 60;
  if (everyMinutes >= 60) return (hourSteps.find((step) => step <= everyMinutes / 60) ?? 1) * 60;
  return minuteSteps.find((step) => step <= everyMinutes) ?? 1;
}

export function pollScheduleOf(everyMinutes: number): Schedule {
  const minutes = pollIntervalOf(everyMinutes);
  const cron =
    minutes === 24 * 60
      ? "0 0 * * *"
      : minutes >= 60
        ? minutes === 60
          ? "0 * * * *"
          : `0 */${minutes / 60} * * *`
        : minutes === 1
          ? "* * * * *"
          : `*/${minutes} * * * *`;
  return { cron, timezone: "UTC" };
}
