import { formatDateTime, formatRelativeTime } from "~/lib/format";

export function TimeAgo({ timestamp }: { timestamp: number | null }) {
  if (timestamp === null) return <span className="text-fg-faint">Never</span>;
  return (
    <time
      dateTime={new Date(timestamp).toISOString()}
      title={formatDateTime(timestamp)}
      suppressHydrationWarning
    >
      {formatRelativeTime(timestamp)}
    </time>
  );
}
