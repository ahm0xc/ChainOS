import { resolveTemplate } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isTimeZone } from "../../schedule.ts";
import type { ActionDefinition } from "../contract.ts";
import { coreOutputs } from "./outputs.ts";
import { done, resolveText } from "./resolve.ts";
import { coreConfigSchemas } from "./schemas.ts";
import type { dateFormats, dateParts, dateRoundUnits, dateUnits } from "./schemas.ts";

type DateUnit = (typeof dateUnits)[number];
type DatePart = (typeof dateParts)[number];
type RoundUnit = (typeof dateRoundUnits)[number];
type DateFormat = (typeof dateFormats)[number];

export type WallTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
};

const dayMs = 24 * 60 * 60_000;

const fixedUnitMs: Partial<Record<DateUnit, number>> = {
  seconds: 1000,
  minutes: 60_000,
  hours: 60 * 60_000,
  days: dayMs,
  weeks: 7 * dayMs,
};

const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const presets: Partial<Record<DateFormat, string>> = {
  date: "yyyy-MM-dd",
  time: "HH:mm:ss",
  dateTime: "yyyy-MM-dd HH:mm:ss",
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterOf(zone: string) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(zone, formatter);
  }
  return formatter;
}

function utcOf(wall: WallTime) {
  const date = new Date(0);
  date.setUTCFullYear(wall.year, wall.month - 1, wall.day);
  date.setUTCHours(wall.hour, wall.minute, wall.second, wall.millisecond);
  return date.getTime();
}

export function wallOfUtc(time: number): WallTime {
  const date = new Date(time);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    millisecond: date.getUTCMilliseconds(),
  };
}

const maxTime = 8.64e15;

export function assertDate(time: number) {
  if (!Number.isFinite(time) || Math.abs(time) > maxTime) {
    throw new Error("The date is outside the range this node can work with.");
  }
  return time;
}

export function wallTimeIn(time: number, zone: string): WallTime {
  assertDate(time);
  const parts = formatterOf(zone).formatToParts(new Date(time));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? "0");
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
    millisecond: ((time % 1000) + 1000) % 1000,
  };
}

function offsetAt(time: number, zone: string) {
  return utcOf(wallTimeIn(time, zone)) - time;
}

// A wall time that happens twice at a clock change reads as the earlier one.
// One the clock skips reads as the same time after the change, so 02:30 becomes 03:30.
export function timeOfWall(wall: WallTime, zone: string) {
  const local = assertDate(utcOf(wall));
  const before = offsetAt(local - dayMs, zone);
  const after = offsetAt(local + dayMs, zone);
  const times = [before, after]
    .filter((offset) => offsetAt(local - offset, zone) === offset)
    .map((offset) => local - offset);
  return times.length > 0 ? Math.min(...times) : local - Math.min(before, after);
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shiftedMonths(wall: WallTime, months: number): WallTime {
  const index = wall.year * 12 + (wall.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = (((index % 12) + 12) % 12) + 1;
  return { ...wall, year, month, day: Math.min(wall.day, daysInMonth(year, month)) };
}

export function addToDate(time: number, amount: number, unit: DateUnit, zone: string) {
  if (unit === "seconds" || unit === "minutes" || unit === "hours") {
    return time + amount * fixedUnitMs[unit]!;
  }
  if (!Number.isInteger(amount)) {
    throw new Error(`Enter a whole number of ${unit} to add or subtract.`);
  }
  const wall = wallTimeIn(time, zone);
  if (unit === "days" || unit === "weeks") {
    const days = unit === "weeks" ? amount * 7 : amount;
    return timeOfWall(wallOfUtc(utcOf(wall) + days * dayMs), zone);
  }
  return timeOfWall(shiftedMonths(wall, unit === "years" ? amount * 12 : amount), zone);
}

export function differenceOf(start: number, end: number, unit: DateUnit, zone: string) {
  if (unit === "seconds" || unit === "minutes" || unit === "hours") {
    return Math.trunc((end - start) / fixedUnitMs[unit]!);
  }
  const from = wallTimeIn(start, zone);
  const to = wallTimeIn(end, zone);
  if (unit === "days" || unit === "weeks") {
    return Math.trunc((utcOf(to) - utcOf(from)) / fixedUnitMs[unit]!);
  }
  let months = (to.year - from.year) * 12 + (to.month - from.month);
  const reached = addToDate(start, months, "months", zone);
  if (end >= start && reached > end) months -= 1;
  if (end < start && reached < end) months += 1;
  return unit === "years" ? Math.trunc(months / 12) : months;
}

function weekdayOf(wall: WallTime) {
  const day = new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDay();
  return day === 0 ? 7 : day;
}

function dayOfYearOf(wall: WallTime) {
  return (
    Math.round(
      (Date.UTC(wall.year, wall.month - 1, wall.day) - Date.UTC(wall.year, 0, 1)) / dayMs,
    ) + 1
  );
}

function isoWeekOf(wall: WallTime) {
  const thursday = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + 4 - weekdayOf(wall)));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.ceil(((thursday.getTime() - yearStart) / dayMs + 1) / 7);
}

export function partOf(time: number, part: DatePart, zone: string) {
  const wall = wallTimeIn(time, zone);
  if (part === "quarter") return Math.ceil(wall.month / 3);
  if (part === "week") return isoWeekOf(wall);
  if (part === "dayOfYear") return dayOfYearOf(wall);
  if (part === "weekday") return weekdayOf(wall);
  return wall[part];
}

function startOf(wall: WallTime, unit: RoundUnit): WallTime {
  const start = { ...wall, second: 0, millisecond: 0 };
  if (unit === "minute") return start;
  start.minute = 0;
  if (unit === "hour") return start;
  start.hour = 0;
  if (unit === "day") return start;
  if (unit === "week") {
    return { ...wallOfUtc(utcOf(start) - (weekdayOf(wall) - 1) * dayMs) };
  }
  start.day = 1;
  if (unit === "month") return start;
  return { ...start, month: 1 };
}

const roundSteps: Record<RoundUnit, { amount: number; unit: DateUnit }> = {
  minute: { amount: 1, unit: "minutes" },
  hour: { amount: 1, unit: "hours" },
  day: { amount: 1, unit: "days" },
  week: { amount: 1, unit: "weeks" },
  month: { amount: 1, unit: "months" },
  year: { amount: 1, unit: "years" },
};

export function roundDate(
  time: number,
  unit: RoundUnit,
  mode: "down" | "up" | "nearest",
  zone: string,
) {
  const exact = unit === "minute" ? 60_000 : unit === "hour" ? 60 * 60_000 : null;
  const offset = offsetAt(time, zone);
  const down =
    exact === null
      ? timeOfWall(startOf(wallTimeIn(time, zone), unit), zone)
      : Math.floor((time + offset) / exact) * exact - offset;
  if (mode === "down" || down === time) return down;
  const step = roundSteps[unit];
  const up = exact === null ? addToDate(down, step.amount, step.unit, zone) : down + exact;
  if (mode === "up") return up;
  return time - down < up - time ? down : up;
}

function padded(value: number, length = 2) {
  return String(Math.abs(value)).padStart(length, "0");
}

function offsetText(time: number, zone: string, separator: string) {
  const minutes = Math.round(offsetAt(time, zone) / 60_000);
  const sign = minutes < 0 ? "-" : "+";
  return `${sign}${padded(Math.trunc(Math.abs(minutes) / 60))}${separator}${padded(Math.abs(minutes) % 60)}`;
}

const tokenPattern =
  /'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|m|ss|s|SSS|a|ZZ|Z/g;

export function formatPattern(time: number, pattern: string, zone: string) {
  const wall = wallTimeIn(time, zone);
  const hour12 = wall.hour % 12 === 0 ? 12 : wall.hour % 12;
  const tokens: Record<string, () => string> = {
    yyyy: () => padded(wall.year, 4),
    yy: () => padded(wall.year % 100),
    MMMM: () => monthNames[wall.month - 1]!,
    MMM: () => monthNames[wall.month - 1]!.slice(0, 3),
    MM: () => padded(wall.month),
    M: () => String(wall.month),
    dd: () => padded(wall.day),
    d: () => String(wall.day),
    EEEE: () => weekdayNames[weekdayOf(wall) - 1]!,
    EEE: () => weekdayNames[weekdayOf(wall) - 1]!.slice(0, 3),
    HH: () => padded(wall.hour),
    H: () => String(wall.hour),
    hh: () => padded(hour12),
    h: () => String(hour12),
    mm: () => padded(wall.minute),
    m: () => String(wall.minute),
    ss: () => padded(wall.second),
    s: () => String(wall.second),
    SSS: () => padded(wall.millisecond, 3),
    a: () => (wall.hour < 12 ? "AM" : "PM"),
    ZZ: () => offsetText(time, zone, ":"),
    Z: () => offsetText(time, zone, ""),
  };
  return pattern.replace(tokenPattern, (token, literal: string | undefined) =>
    literal === undefined ? tokens[token]!() : literal,
  );
}

export function formatDate(time: number, format: DateFormat, custom: string, zone: string) {
  assertDate(time);
  if (format === "unix") return Math.floor(time / 1000);
  if (format === "unixMs") return time;
  if (format === "custom") return formatPattern(time, custom, zone);
  if (format === "iso") {
    const offset = offsetAt(time, zone) === 0 ? "'Z'" : "ZZ";
    return formatPattern(time, `yyyy-MM-dd'T'HH:mm:ss.SSS${offset}`, zone);
  }
  return formatPattern(time, presets[format]!, zone);
}

const isoPattern =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;

const zonedPattern =
  /(?:\d\s*z|:\d{2}(?:\.\d+)?\s*[+-]\d{2}(?::?\d{2})?|\b(?:gmt|utc|ut|[ecmp][sd]t)(?:[+-]\d{1,2}(?::?\d{2})?)?(?:\s*\(.*\))?)$/i;

function isRealWall(wall: WallTime) {
  return (
    wall.month >= 1 &&
    wall.month <= 12 &&
    wall.day >= 1 &&
    wall.day <= daysInMonth(wall.year, wall.month) &&
    wall.hour <= 23 &&
    wall.minute <= 59 &&
    wall.second <= 59
  );
}

function offsetOfText(text: string) {
  if (text.toUpperCase() === "Z") return 0;
  const digits = text.slice(1).replace(":", "");
  const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || "0");
  return (text.startsWith("-") ? -minutes : minutes) * 60_000;
}

function timeOfIso(match: RegExpExecArray, zone: string) {
  const wall = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4] ?? 0),
    minute: Number(match[5] ?? 0),
    second: Number(match[6] ?? 0),
    millisecond: Number((match[7] ?? "0").slice(0, 3).padEnd(3, "0")),
  };
  if (!isRealWall(wall)) return null;
  return match[8] ? utcOf(wall) - offsetOfText(match[8]) : timeOfWall(wall, zone);
}

// Text in another shape is parsed as UTC and then read as wall time, so the server's own zone never counts.
function timeOfLooseText(text: string, zone: string) {
  if (zonedPattern.test(text)) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const parsed = Date.parse(`${text} UTC`);
  return Number.isNaN(parsed) ? null : timeOfWall(wallOfUtc(parsed), zone);
}

function timeOfNumber(value: number) {
  return Math.abs(value) < 100_000_000_000 ? value * 1000 : value;
}

// A date written without a zone is read as wall time in the node's time zone.
export function parseDate(value: JsonValue, zone: string, label: string, now: number) {
  if (value === null || value === "") return now;
  if (typeof value === "number" && Number.isFinite(value)) return timeOfNumber(value);
  if (typeof value === "string") {
    const text = value.trim();
    if (text === "" || text.toLowerCase() === "now") return now;
    if (/^-?\d+(\.\d+)?$/.test(text)) return timeOfNumber(Number(text));
    const iso = isoPattern.exec(text);
    const parsed = iso ? timeOfIso(iso, zone) : timeOfLooseText(text, zone);
    if (parsed !== null) return parsed;
  }
  throw new Error(
    `${label} is not a date this node can read. Use an ISO date such as 2026-01-31T09:00:00Z, or a Unix time.`,
  );
}

const unitOptions = [
  { value: "seconds", label: "Seconds" },
  { value: "minutes", label: "Minutes" },
  { value: "hours", label: "Hours" },
  { value: "days", label: "Days" },
  { value: "weeks", label: "Weeks" },
  { value: "months", label: "Months" },
  { value: "years", label: "Years" },
];

export const dateTimeAction: ActionDefinition<typeof coreConfigSchemas.date_time> = {
  label: "Date & Time",
  description: "Format a date, add or subtract time, or compare two dates.",
  category: "data",
  keyPrefix: "date",
  icon: "Calendar",
  templates: "raw",
  docs: {
    result:
      "format, add, subtract and round give the date as text in the chosen format (a number for unix and unixMs). difference gives a whole number of unit from date to endDate. extract gives a number. An empty date means now. timezone is an IANA name, and the project's time zone when empty; a date written without a zone is read in it.",
  },
  config: coreConfigSchemas.date_time,
  output: coreOutputs.date_time,
  fields: [
    {
      kind: "select",
      name: "operation",
      label: "Operation",
      options: [
        { value: "format", label: "Format a date" },
        { value: "add", label: "Add time" },
        { value: "subtract", label: "Subtract time" },
        { value: "difference", label: "Time between two dates" },
        { value: "extract", label: "Extract a part" },
        { value: "round", label: "Round a date" },
      ],
    },
    {
      kind: "text",
      name: "date",
      label: "Date",
      placeholder: "{{ trigger.body.createdAt }}",
      help: "An ISO date or a Unix time. Leave empty for now.",
    },
    {
      kind: "text",
      name: "endDate",
      label: "End date",
      placeholder: "{{ nodes.http_1.body.dueAt }}",
      help: "Leave empty for now.",
      showWhen: { field: "operation", equals: ["difference"] },
    },
    {
      kind: "text",
      name: "amount",
      label: "Amount",
      placeholder: "1",
      showWhen: { field: "operation", equals: ["add", "subtract"] },
    },
    {
      kind: "select",
      name: "unit",
      label: "Unit",
      options: unitOptions,
      showWhen: { field: "operation", equals: ["add", "subtract", "difference"] },
    },
    {
      kind: "select",
      name: "part",
      label: "Part",
      options: [
        { value: "year", label: "Year" },
        { value: "quarter", label: "Quarter" },
        { value: "month", label: "Month" },
        { value: "week", label: "Week of the year" },
        { value: "day", label: "Day of the month" },
        { value: "dayOfYear", label: "Day of the year" },
        { value: "weekday", label: "Day of the week (Monday is 1)" },
        { value: "hour", label: "Hour" },
        { value: "minute", label: "Minute" },
        { value: "second", label: "Second" },
        { value: "millisecond", label: "Millisecond" },
      ],
      showWhen: { field: "operation", equals: ["extract"] },
    },
    {
      kind: "select",
      name: "roundTo",
      label: "Round to the",
      options: [
        { value: "minute", label: "Minute" },
        { value: "hour", label: "Hour" },
        { value: "day", label: "Day" },
        { value: "week", label: "Week (starts on Monday)" },
        { value: "month", label: "Month" },
        { value: "year", label: "Year" },
      ],
      showWhen: { field: "operation", equals: ["round"] },
    },
    {
      kind: "select",
      name: "roundMode",
      label: "Direction",
      options: [
        { value: "down", label: "Down" },
        { value: "up", label: "Up" },
        { value: "nearest", label: "To the nearest" },
      ],
      showWhen: { field: "operation", equals: ["round"] },
    },
    {
      kind: "select",
      name: "format",
      label: "Output format",
      options: [
        { value: "iso", label: "ISO (2026-01-31T09:00:00.000Z)" },
        { value: "date", label: "Date (2026-01-31)" },
        { value: "time", label: "Time (09:00:00)" },
        { value: "dateTime", label: "Date and time (2026-01-31 09:00:00)" },
        { value: "unix", label: "Unix time in seconds" },
        { value: "unixMs", label: "Unix time in milliseconds" },
        { value: "custom", label: "Custom" },
      ],
      showWhen: { field: "operation", equals: ["format", "add", "subtract", "round"] },
    },
    {
      kind: "text",
      name: "custom",
      label: "Custom format",
      placeholder: "EEE, d MMM yyyy 'at' HH:mm",
      help: "Tokens: yyyy yy MMMM MMM MM M dd d EEEE EEE HH H hh h mm m ss s SSS a ZZ Z. Put other text in single quotes.",
      showWhen: { field: "format", equals: ["custom"] },
    },
    {
      kind: "timezone",
      name: "timezone",
      label: "Time zone",
      help: "Leave empty to use the project's time zone.",
    },
  ],
  run: async ({ config, evaluate, setInput, timezone }) => {
    const zone = (await resolveText(config.timezone, evaluate)).trim() || timezone;
    const now = Date.now();
    const date = await resolveTemplate(config.date, evaluate);
    const endDate = await resolveTemplate(config.endDate, evaluate);
    const amountText = (await resolveText(config.amount, evaluate)).trim();
    const custom = await resolveText(config.custom, evaluate);
    setInput({ operation: config.operation, date, timezone: zone });
    if (!isTimeZone(zone)) {
      throw new Error(`${zone} is not a time zone. Use a name such as Europe/Berlin.`);
    }
    const time = parseDate(date, zone, "Date", now);
    const formatted = (value: number) => done(formatDate(value, config.format, custom, zone));
    if (config.operation === "format") return formatted(time);
    if (config.operation === "extract") return done(partOf(time, config.part, zone));
    if (config.operation === "round") {
      return formatted(roundDate(time, config.roundTo, config.roundMode, zone));
    }
    if (config.operation === "difference") {
      const end = parseDate(endDate, zone, "End date", now);
      return done(differenceOf(time, end, config.unit, zone));
    }
    const amount = amountText === "" ? Number.NaN : Number(amountText);
    if (!Number.isFinite(amount)) throw new Error("Amount must be a number.");
    const signed = config.operation === "subtract" ? -amount : amount;
    return formatted(addToDate(time, signed, config.unit, zone));
  },
};
