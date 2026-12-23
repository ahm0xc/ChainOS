import type { IcsMoment } from "./time.ts";
import { dayMs, instantOf, instantOfWall, momentOf } from "./time.ts";

type Frequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

type WeekdayRule = { day: number; ordinal: number };

type Until = { ms: number; isInstant: boolean };

type Rule = {
  frequency: Frequency;
  interval: number;
  count: number | null;
  until: Until | null;
  byDay: WeekdayRule[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  weekStart: number;
};

export type StepBudget = { steps: number };

export type Expansion = { starts: number[]; isComplete: boolean };

const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const frequencies: readonly string[] = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];
const unsupportedParts = ["BYWEEKNO", "BYYEARDAY", "BYHOUR", "BYMINUTE", "BYSECOND"];
const maxSteps = 50_000;
const maxWeekdayOrdinal = 5;

export const maxOccurrences = 2000;

function numbersOf(value: string | undefined, lowest: number, highest: number) {
  if (!value) return [];
  const numbers = new Set(value.split(",").map((item) => Number(item.trim())));
  const isValid = [...numbers].every(
    (item) => Number.isInteger(item) && item !== 0 && item >= lowest && item <= highest,
  );
  return isValid ? [...numbers] : null;
}

function weekdayRulesOf(value: string | undefined): WeekdayRule[] | null {
  if (!value) return [];
  const rules = new Map<string, WeekdayRule>();
  for (const item of value.split(",")) {
    const match = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(item.trim());
    if (!match) return null;
    const day = weekdays.indexOf((match[2] ?? "").toUpperCase());
    const ordinal = Number(match[1] ?? 0);
    if (Math.abs(ordinal) > maxWeekdayOrdinal) return null;
    rules.set(`${day}:${ordinal}`, { day, ordinal });
  }
  return [...rules.values()];
}

// Returns null for a rule this expander does not cover, so the caller can fall back to the series itself.
export function parseRule(value: string): Rule | null {
  const parts = new Map<string, string>();
  for (const item of value.split(";")) {
    const equals = item.indexOf("=");
    if (equals > 0) parts.set(item.slice(0, equals).trim().toUpperCase(), item.slice(equals + 1));
  }
  const frequency = (parts.get("FREQ") ?? "").toUpperCase();
  if (!frequencies.includes(frequency)) return null;
  if (unsupportedParts.some((part) => parts.has(part))) return null;
  const byDay = weekdayRulesOf(parts.get("BYDAY"));
  if (!byDay) return null;
  const byMonth = numbersOf(parts.get("BYMONTH"), 1, 12);
  const bySetPos = numbersOf(parts.get("BYSETPOS"), -366, 366);
  const byMonthDay = numbersOf(parts.get("BYMONTHDAY"), -31, 31);
  if (!byMonth || !bySetPos || !byMonthDay) return null;
  const isYearly = frequency === "YEARLY";
  if (isYearly && byDay.length > 0 && byMonth.length === 0) return null;
  if (bySetPos.length > 0 && (frequency === "DAILY" || frequency === "WEEKLY")) return null;
  if (bySetPos.length > 0 && isYearly && byMonth.length > 1) return null;
  if (frequency !== "MONTHLY" && !isYearly && byDay.some((rule) => rule.ordinal !== 0)) return null;
  const interval = Number(parts.get("INTERVAL") ?? 1);
  const count = parts.has("COUNT") ? Number(parts.get("COUNT")) : null;
  if (!Number.isInteger(interval) || interval < 1) return null;
  if (count !== null && (!Number.isInteger(count) || count < 1)) return null;
  const untilMoment = parts.has("UNTIL") ? momentOf(parts.get("UNTIL") ?? "", {}) : null;
  if (parts.has("UNTIL") && !untilMoment) return null;
  const weekStart = weekdays.indexOf((parts.get("WKST") ?? "MO").toUpperCase());
  return {
    frequency: frequency as Frequency,
    interval,
    count,
    until: untilMoment
      ? {
          ms: untilMoment.kind === "date" ? untilMoment.local + dayMs - 1 : untilMoment.local,
          isInstant: untilMoment.kind === "utc",
        }
      : null,
    byDay,
    byMonthDay,
    byMonth,
    bySetPos,
    weekStart: weekStart === -1 ? 1 : weekStart,
  };
}

function weekdayOf(day: number) {
  return new Date(day).getUTCDay();
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function picked<T>(list: T[], position: number) {
  return position > 0 ? list[position - 1] : list[list.length + position];
}

function monthDaysOf(rule: Rule, year: number, month: number, fallbackDay: number) {
  const total = daysInMonth(year, month);
  const hasWeekdays = rule.byDay.length > 0;
  const hasMonthDays = rule.byMonthDay.length > 0;
  const fromWeekdays = new Set<number>();
  const firstWeekday = weekdayOf(Date.UTC(year, month, 1));
  for (const { day, ordinal } of rule.byDay) {
    const matching: number[] = [];
    for (let date = 1 + ((day - firstWeekday + 7) % 7); date <= total; date += 7) {
      matching.push(date);
    }
    const chosen = ordinal === 0 ? matching : [picked(matching, ordinal)];
    for (const date of chosen) if (date !== undefined) fromWeekdays.add(date);
  }
  const fromMonthDays = new Set(
    rule.byMonthDay
      .map((date) => (date < 0 ? total + 1 + date : date))
      .filter((date) => date >= 1 && date <= total),
  );
  let days: number[];
  if (hasWeekdays && hasMonthDays) days = [...fromWeekdays].filter((d) => fromMonthDays.has(d));
  else if (hasWeekdays) days = [...fromWeekdays];
  else if (hasMonthDays) days = [...fromMonthDays];
  else days = fallbackDay <= total ? [fallbackDay] : [];
  days.sort((a, b) => a - b);
  if (rule.bySetPos.length === 0) return days;
  const chosen = rule.bySetPos.flatMap((position) => {
    const date = picked(days, position);
    return date === undefined ? [] : [date];
  });
  return [...new Set(chosen)].sort((a, b) => a - b);
}

function matchesDay(rule: Rule, day: number) {
  const date = new Date(day);
  if (rule.byMonth.length > 0 && !rule.byMonth.includes(date.getUTCMonth() + 1)) return false;
  if (rule.byDay.length > 0 && !rule.byDay.some((item) => item.day === date.getUTCDay())) {
    return false;
  }
  if (rule.byMonthDay.length === 0) return true;
  const total = daysInMonth(date.getUTCFullYear(), date.getUTCMonth());
  return rule.byMonthDay.some((item) => (item < 0 ? total + 1 + item : item) === date.getUTCDate());
}

function* periodsOf(rule: Rule, firstDay: number): Generator<number[]> {
  const first = new Date(firstDay);
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth();
  const date = first.getUTCDate();
  if (rule.frequency === "DAILY") {
    for (let step = 0; ; step++) {
      const day = firstDay + step * rule.interval * dayMs;
      yield matchesDay(rule, day) ? [day] : [];
    }
  }
  if (rule.frequency === "WEEKLY") {
    const weekStart = firstDay - ((weekdayOf(firstDay) - rule.weekStart + 7) % 7) * dayMs;
    const chosen = rule.byDay.length > 0 ? rule.byDay.map((item) => item.day) : [first.getUTCDay()];
    const offsets = [...new Set(chosen.map((day) => (day - rule.weekStart + 7) % 7))].sort(
      (a, b) => a - b,
    );
    const monthsOnly: Rule = { ...rule, byDay: [], byMonthDay: [] };
    for (let step = 0; ; step++) {
      const base = weekStart + step * rule.interval * 7 * dayMs;
      yield offsets.map((offset) => base + offset * dayMs).filter((d) => matchesDay(monthsOnly, d));
    }
  }
  if (rule.frequency === "MONTHLY") {
    for (let step = 0; ; step++) {
      const index = month + step * rule.interval;
      const targetYear = year + Math.floor(index / 12);
      const targetMonth = index % 12;
      if (rule.byMonth.length > 0 && !rule.byMonth.includes(targetMonth + 1)) {
        yield [];
        continue;
      }
      yield monthDaysOf(rule, targetYear, targetMonth, date).map((d) =>
        Date.UTC(targetYear, targetMonth, d),
      );
    }
  }
  const months =
    rule.byMonth.length > 0 ? [...rule.byMonth].sort((a, b) => a - b).map((m) => m - 1) : [month];
  for (let step = 0; ; step++) {
    const targetYear = year + step * rule.interval;
    yield months.flatMap((targetMonth) =>
      monthDaysOf(rule, targetYear, targetMonth, date).map((d) =>
        Date.UTC(targetYear, targetMonth, d),
      ),
    );
  }
}

function isPastUntil(until: Until | null, local: number, start: IcsMoment) {
  if (!until) return false;
  if (until.isInstant && start.kind === "zoned") {
    return instantOfWall(local, start.zone) > until.ms;
  }
  return local > until.ms;
}

// Works in the event's own wall-clock time, so a 9:00 series stays at 9:00 across daylight saving changes.
export function expandRule(input: {
  rule: Rule;
  start: IcsMoment;
  durationMs: number;
  fromMs: number;
  untilMs: number;
  fallbackZone: string | null;
  budget: StepBudget;
}): Expansion {
  const { rule, start, fromMs, untilMs, fallbackZone, budget } = input;
  const timeOfDay = ((start.local % dayMs) + dayMs) % dayMs;
  const firstDay = start.local - timeOfDay;
  const starts: number[] = [];
  let produced = 0;
  let steps = 0;
  const stepCost = (1 + rule.byDay.length) * Math.max(1, rule.byMonth.length);
  for (const days of periodsOf(rule, firstDay)) {
    budget.steps -= stepCost;
    if (++steps > maxSteps || budget.steps < 0) return { starts, isComplete: false };
    for (const day of days) {
      const local = day + timeOfDay;
      if (local < start.local) continue;
      if (isPastUntil(rule.until, local, start)) return { starts, isComplete: true };
      if (rule.count !== null && produced >= rule.count) return { starts, isComplete: true };
      produced++;
      if (local > untilMs + dayMs) return { starts, isComplete: true };
      if (local + input.durationMs < fromMs - dayMs) continue;
      const instant = instantOf({ ...start, local }, fallbackZone);
      if (instant >= untilMs) return { starts, isComplete: true };
      if (instant + input.durationMs <= fromMs && instant < fromMs) continue;
      starts.push(local);
      if (starts.length >= maxOccurrences) return { starts, isComplete: false };
    }
    if (rule.count !== null && produced >= rule.count) return { starts, isComplete: true };
  }
  return { starts, isComplete: true };
}
