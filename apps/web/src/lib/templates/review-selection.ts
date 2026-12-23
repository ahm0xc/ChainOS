import type { TemplateReviewStatus } from "~/lib/db/schema";

export function versionsAwaitingReviewEmail<
  T extends { reviewStatus: TemplateReviewStatus; reviewEmailedAt: Date | null },
>(rows: T[]) {
  return rows.filter(
    (row) =>
      (row.reviewStatus === "approved" || row.reviewStatus === "rejected") &&
      row.reviewEmailedAt === null,
  );
}

export function latestPendingPerTemplate<T extends { templateId: string; version: number }>(
  rows: T[],
) {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const known = latest.get(row.templateId);
    if (!known || row.version > known.version) latest.set(row.templateId, row);
  }
  return rows.filter((row) => latest.get(row.templateId) === row);
}
