export function formatDuration(ms: number | null) {
  if (ms === null) return "—";
  const rounded = Math.max(0, Math.round(ms));
  if (rounded < 1000) return `${rounded} ms`;
  if (rounded < 9950) return `${(rounded / 1000).toFixed(1)} s`;
  const seconds = Math.round(rounded / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function durationOf(startedAt: number | null, finishedAt: number | null) {
  if (startedAt === null || finishedAt === null) return null;
  return finishedAt - startedAt;
}

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function formatRelativeTime(timestamp: number, now = Date.now()) {
  const diff = timestamp - now;
  if (Math.abs(diff) < minuteMs) return "just now";
  const minutes = Math.round(diff / minuteMs);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(diff / hourMs);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(diff / dayMs), "day");
}

const dateTimeFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function formatDateTime(timestamp: number) {
  return dateTimeFormat.format(timestamp);
}
