import { expect, test } from "bun:test";

import {
  filterTemplateReviews,
  isReviewRequestType,
  pageOfReviews,
  reviewRequestTypeOf,
  type ReviewFilterRow,
} from "./review-filter";

function row(overrides: Partial<ReviewFilterRow> & { id: string }) {
  return {
    name: "Template",
    summary: "A summary",
    creatorName: "Creator",
    ownerName: "Owner",
    ownerEmail: "owner@example.com",
    category: null,
    approvedVersion: null,
    ...overrides,
  };
}

const rows = [
  row({
    id: "swap",
    name: "Token Swap Bot",
    creatorName: "Ada Labs",
    ownerName: "Ada Lovelace",
    ownerEmail: "ada@lovelace.dev",
    category: "trading",
    approvedVersion: null,
  }),
  row({
    id: "alerts",
    name: "Whale Alerts",
    creatorName: "Grace Tools",
    ownerName: "Grace Hopper",
    ownerEmail: "grace@navy.mil",
    category: "monitoring",
    approvedVersion: 2,
  }),
  row({
    id: "rebalance",
    name: "Portfolio Rebalancer",
    summary: "Whale friendly rebalancing",
    creatorName: "Ada Labs",
    ownerName: "Ada Lovelace",
    ownerEmail: "ada@lovelace.dev",
    category: "trading",
    approvedVersion: 1,
  }),
];

function ids(filtered: { id: string }[]) {
  return filtered.map((item) => item.id);
}

test("searching by owner email finds the owner's templates", () => {
  expect(ids(filterTemplateReviews(rows, { query: "grace@navy" }))).toEqual(["alerts"]);
});

test("searching by owner name finds the owner's templates", () => {
  expect(ids(filterTemplateReviews(rows, { query: "lovelace" }))).toEqual(["swap", "rebalance"]);
});

test("searching by template name finds the template", () => {
  expect(ids(filterTemplateReviews(rows, { query: "rebalancer" }))).toEqual(["rebalance"]);
});

test("searching does not look at the summary", () => {
  expect(ids(filterTemplateReviews(rows, { query: "friendly" }))).toEqual([]);
});

test("every search term must match some field, and terms can match different fields", () => {
  expect(ids(filterTemplateReviews(rows, { query: "ada swap" }))).toEqual(["swap"]);
  expect(ids(filterTemplateReviews(rows, { query: "grace swap" }))).toEqual([]);
});

test("searching ignores case and extra whitespace", () => {
  expect(ids(filterTemplateReviews(rows, { query: "  WHALE   hopper  " }))).toEqual(["alerts"]);
  expect(ids(filterTemplateReviews(rows, { query: "   " }))).toEqual([
    "swap",
    "alerts",
    "rebalance",
  ]);
});

test("request type separates new listings from updates", () => {
  expect(reviewRequestTypeOf({ approvedVersion: null })).toBe("new");
  expect(reviewRequestTypeOf({ approvedVersion: 3 })).toBe("update");
  expect(ids(filterTemplateReviews(rows, { request: "new" }))).toEqual(["swap"]);
  expect(ids(filterTemplateReviews(rows, { request: "update" }))).toEqual(["alerts", "rebalance"]);
});

test("only known request types are accepted", () => {
  expect(isReviewRequestType("new")).toBe(true);
  expect(isReviewRequestType("update")).toBe(true);
  expect(isReviewRequestType("other")).toBe(false);
  expect(isReviewRequestType(undefined)).toBe(false);
});

test("category keeps only rows in that exact category", () => {
  expect(ids(filterTemplateReviews(rows, { category: "trading" }))).toEqual(["swap", "rebalance"]);
  expect(ids(filterTemplateReviews(rows, { category: "Trading" }))).toEqual([]);
});

test("all given filters must match together", () => {
  expect(
    ids(filterTemplateReviews(rows, { query: "ada", request: "update", category: "trading" })),
  ).toEqual(["rebalance"]);
  expect(ids(filterTemplateReviews(rows, { query: "grace", category: "trading" }))).toEqual([]);
});

test("no filters returns every row in order without changing the input", () => {
  const input = [...rows];
  const filtered = filterTemplateReviews(input, {});
  expect(filtered).toEqual(rows);
  expect(input).toEqual(rows);
});

test("pages are cut by size and report their range", () => {
  const numbers = [1, 2, 3, 4, 5];
  expect(pageOfReviews(numbers, 2, 2)).toEqual({
    items: [3, 4],
    page: 2,
    pageCount: 3,
    total: 5,
    from: 3,
    to: 4,
  });
  expect(pageOfReviews(numbers, 3, 2).items).toEqual([5]);
});

test("a page outside the range falls back to the nearest real page", () => {
  const numbers = [1, 2, 3];
  expect(pageOfReviews(numbers, 9, 2).page).toBe(2);
  expect(pageOfReviews(numbers, 0, 2).page).toBe(1);
  expect(pageOfReviews(numbers, undefined, 2).page).toBe(1);
  expect(pageOfReviews([], 4, 2)).toEqual({
    items: [],
    page: 1,
    pageCount: 1,
    total: 0,
    from: 0,
    to: 0,
  });
});
