import { describe, expect, test } from "bun:test";

import {
  portablePayloadSchema,
  templatePayloadOf,
  templatePayloadSchema,
  workflowFilePayloadOf,
  workflowFilePayloadSchema,
} from "./payload";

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

const workflowFile = {
  name: "Notify Discord",
  graph: { nodes: [], edges: [] },
  requirements: payload.requirements,
};

describe("workflowFilePayloadOf", () => {
  test("builds a workflow file payload", () => {
    expect(workflowFilePayloadOf(workflowFile)).toEqual({
      format: "chainos-workflow",
      formatVersion: 1,
      ...workflowFile,
    });
  });

  test("rejects an empty name and unknown versions", () => {
    expect(() => workflowFilePayloadOf({ ...workflowFile, name: "" })).toThrow();
    expect(
      workflowFilePayloadSchema.safeParse({
        ...workflowFilePayloadOf(workflowFile),
        formatVersion: 2,
      }).success,
    ).toBe(false);
  });
});

describe("portablePayloadSchema", () => {
  test("accepts both formats", () => {
    expect(portablePayloadSchema.parse(templatePayloadOf(payload)).format).toBe("chainos-template");
    expect(portablePayloadSchema.parse(workflowFilePayloadOf(workflowFile)).format).toBe(
      "chainos-workflow",
    );
  });

  test("rejects unknown formats and a template missing its details", () => {
    expect(
      portablePayloadSchema.safeParse({ ...workflowFilePayloadOf(workflowFile), format: "other" })
        .success,
    ).toBe(false);
    expect(
      portablePayloadSchema.safeParse({
        ...workflowFilePayloadOf(workflowFile),
        format: "chainos-template",
      }).success,
    ).toBe(false);
  });
});
