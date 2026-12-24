import { expect, test } from "bun:test";

import { pageOfReviews } from "./review-filter";

test("the pages hold every review exactly once, for every list up to 25 long and page size up to 8", () => {
  for (let total = 0; total <= 25; total++) {
    const rows = Array.from({ length: total }, (_, index) => index);
    for (let size = 1; size <= 8; size++) {
      const { pageCount } = pageOfReviews(rows, 1, size);
      const seen: number[] = [];
      for (let page = 1; page <= pageCount; page++) {
        const result = pageOfReviews(rows, page, size);
        seen.push(...result.items);
        expect(result.page).toBe(page);
        expect(result.to - result.from + 1).toBe(total === 0 ? 1 : result.items.length);
      }
      expect(seen).toEqual(rows);
    }
  }
});

test("a page that does not exist gives the nearest one that does", () => {
  const rows = Array.from({ length: 25 }, (_, index) => index);
  for (const page of [undefined, NaN, -Infinity, -1, 0, 0.5, 1.9, 3, 99, Infinity]) {
    const result = pageOfReviews(rows, page, 10);
    expect(result.items.length).toBeGreaterThan(0);
    expect([1, 2, 3]).toContain(result.page);
  }
});
