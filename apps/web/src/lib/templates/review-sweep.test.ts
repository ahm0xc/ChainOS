import { describe, expect, test } from "bun:test";

import { versionsAwaitingReviewEmail } from "./review-selection";

describe("versionsAwaitingReviewEmail", () => {
  test("selects approved and rejected versions that have not been emailed", () => {
    const emailedAt = new Date("2026-12-19T00:00:00.000Z");
    expect(
      versionsAwaitingReviewEmail([
        { id: "none", reviewStatus: "none", reviewEmailedAt: null },
        { id: "pending", reviewStatus: "pending", reviewEmailedAt: null },
        { id: "approved", reviewStatus: "approved", reviewEmailedAt: null },
        { id: "rejected", reviewStatus: "rejected", reviewEmailedAt: null },
        { id: "approved-sent", reviewStatus: "approved", reviewEmailedAt: emailedAt },
        { id: "rejected-sent", reviewStatus: "rejected", reviewEmailedAt: emailedAt },
      ]).map((row) => row.id),
    ).toEqual(["approved", "rejected"]);
  });
});
