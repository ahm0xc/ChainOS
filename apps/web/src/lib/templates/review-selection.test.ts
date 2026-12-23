import { expect, test } from "bun:test";

import { latestPendingPerTemplate } from "./review-selection";

test("the review queue keeps only the newest pending version of each template", () => {
  const rows = [
    { templateId: "a", version: 2 },
    { templateId: "b", version: 1 },
    { templateId: "a", version: 3 },
  ];
  expect(latestPendingPerTemplate(rows)).toEqual([
    { templateId: "b", version: 1 },
    { templateId: "a", version: 3 },
  ]);
});
