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
