import { describe, expect, test } from "bun:test";

import { templatePayloadOf, templatePayloadSchema } from "./payload";

const payload = {
  name: "Notify Discord",
  summary: "Post a message when a form is submitted.",
  description: "A short walkthrough.",
  category: "notifications" as const,
  creatorName: "Ada",
  graph: { nodes: [], edges: [] },
  requirements: {
    plugins: [],
    secrets: [],
    nodeTypes: [],
    hosts: [],
    codeNodeCount: 0,
    needsWorkflowChoice: 0,
  },
  requirementNotes: { plugins: {}, secrets: {} },
};

describe("templatePayloadOf", () => {
  test("builds a portable payload", () => {
    expect(templatePayloadOf(payload)).toEqual({
      format: "chainos-template",
      formatVersion: 1,
      ...payload,
    });
  });

  test("rejects oversized summaries and unknown formats", () => {
    expect(() => templatePayloadOf({ ...payload, summary: "x".repeat(161) })).toThrow();
    expect(
      templatePayloadSchema.safeParse({ ...templatePayloadOf(payload), format: "other" }).success,
    ).toBe(false);
  });
});
