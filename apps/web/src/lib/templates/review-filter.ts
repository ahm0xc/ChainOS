export const reviewRequestTypes = ["new", "update"] as const;

export type ReviewRequestType = (typeof reviewRequestTypes)[number];

export type ReviewFilterRow = {
  name: string;
  summary: string;
  creatorName: string;
  ownerName: string;
  ownerEmail: string;
  category: string | null;
  approvedVersion: number | null;
};

export type ReviewFilters = { query?: string; request?: ReviewRequestType; category?: string };

export function isReviewRequestType(value: unknown): value is ReviewRequestType {
  return reviewRequestTypes.some((type) => type === value);
}

export function reviewRequestTypeOf(row: { approvedVersion: number | null }): ReviewRequestType {
  return row.approvedVersion === null ? "new" : "update";
}

function queryTerms(query: string | undefined) {
  return (query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function matchesTerms(row: ReviewFilterRow, terms: string[]) {
  if (terms.length === 0) return true;
  const fields = [row.name, row.creatorName, row.ownerName, row.ownerEmail].map((field) =>
    field.toLowerCase(),
  );
  return terms.every((term) => fields.some((field) => field.includes(term)));
}

export function filterTemplateReviews<T extends ReviewFilterRow>(
  rows: T[],
  filters: ReviewFilters,
): T[] {
  const terms = queryTerms(filters.query);
  return rows.filter(
    (row) =>
      matchesTerms(row, terms) &&
      (filters.request === undefined || reviewRequestTypeOf(row) === filters.request) &&
      (filters.category === undefined || row.category === filters.category),
  );
}

export const reviewPageSize = 20;

export function pageOfReviews<T>(rows: T[], page: number | undefined, size = reviewPageSize) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, Math.trunc(page ?? 1) || 1), pageCount);
  const start = (current - 1) * size;
  const items = rows.slice(start, start + size);
  return {
    items,
    page: current,
    pageCount,
    total: rows.length,
    from: items.length === 0 ? 0 : start + 1,
    to: start + items.length,
  };
}
