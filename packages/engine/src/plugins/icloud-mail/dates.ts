const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const maxMailDateLength = 256;

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const zoneOffsets: Record<string, number> = {
  UT: 0,
  UTC: 0,
  GMT: 0,
  Z: 0,
  EST: -300,
  EDT: -240,
  CST: -360,
  CDT: -300,
  MST: -420,
  MDT: -360,
  PST: -480,
  PDT: -420,
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function monthIndexOf(name: string) {
  return monthNames.findIndex((month) => month.toLowerCase() === name.slice(0, 3).toLowerCase());
}

function dateOf(value: Date | string) {
  if (value instanceof Date) return value;
  const day = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (day) return new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])));
  return new Date(value);
}

export function imapDate(value: Date | string) {
  const date = dateOf(value);
  if (Number.isNaN(date.getTime())) throw new Error(`${String(value)} is not a date.`);
  return `${date.getUTCDate()}-${monthNames[date.getUTCMonth()]}-${date.getUTCFullYear()}`;
}

export function imapDateTime(date: Date) {
  return `${pad(date.getUTCDate())}-${monthNames[date.getUTCMonth()]}-${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`;
}

export function mailDate(date: Date) {
  return `${dayNames[date.getUTCDay()]}, ${date.getUTCDate()} ${monthNames[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`;
}

function isoOf(parts: {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  offsetMinutes: number;
}) {
  const time =
    Date.UTC(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second) -
    parts.offsetMinutes * 60_000;
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function offsetOf(zone: string | undefined) {
  if (!zone) return 0;
  const numeric = zone.match(/^([+-])(\d{2})(\d{2})$/);
  if (numeric) {
    const minutes = Number(numeric[2]) * 60 + Number(numeric[3]);
    return numeric[1] === "-" ? -minutes : minutes;
  }
  return zoneOffsets[zone.toUpperCase()] ?? 0;
}

export function parseInternalDate(value: string): string | null {
  const match = value
    .trim()
    .match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})$/);
  if (!match) return null;
  const month = monthIndexOf(match[2] as string);
  if (month < 0) return null;
  return isoOf({
    year: Number(match[3]),
    month,
    day: Number(match[1]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6]),
    offsetMinutes: offsetOf(match[7]),
  });
}

export function parseMailDate(value: string): string | null {
  const cleaned = value
    .slice(0, maxMailDateLength)
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = cleaned.match(
    /^(?:[A-Za-z]{3},?\s*)?(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4}|[A-Za-z]{1,5})?$/,
  );
  if (match) {
    const month = monthIndexOf(match[2] as string);
    const rawYear = Number(match[3]);
    const year =
      match[3]?.length === 2 ? (rawYear < 50 ? 2000 + rawYear : 1900 + rawYear) : rawYear;
    if (month >= 0) {
      return isoOf({
        year,
        month,
        day: Number(match[1]),
        hour: Number(match[4]),
        minute: Number(match[5]),
        second: Number(match[6] ?? 0),
        offsetMinutes: offsetOf(match[7]),
      });
    }
  }
  const fallback = new Date(cleaned);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}
