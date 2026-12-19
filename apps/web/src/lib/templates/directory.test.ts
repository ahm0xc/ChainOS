import { describe, expect, test } from "bun:test";

import { parseDirectoryListResponse, parseDirectoryPayloadResponse } from "./directory-parse";

const requirements = {
  plugins: [],
  secrets: [],
  nodeTypes: ["http_request"],
  hosts: [],
  codeNodeCount: 0,
  needsWorkflowChoice: 0,
};

const payload = {
  format: "chainos-template" as const,
  formatVersion: 1 as const,
  name: "Notify Discord",
  summary: "Post a message when a form is submitted.",
  description: "A short walkthrough.",
  category: "notifications" as const,
  creatorName: "Ada",
  graph: { nodes: [], edges: [] },
  requirements,
  requirementNotes: { plugins: {}, secrets: {} },
  version: 2,
  importCount: 4,
  isReviewed: true,
};

describe("parseDirectoryListResponse", () => {
  test("accepts a directory page", () => {
    const page = parseDirectoryListResponse({
      items: [
        {
          token: "tok_1",
          name: payload.name,
          summary: payload.summary,
          description: payload.description,
          category: payload.category,
          creatorName: payload.creatorName,
          version: payload.version,
          requirements,
          requirementNotes: payload.requirementNotes,
          importCount: payload.importCount,
          updatedAt: 1,
          isReviewed: true,
        },
      ],
      nextCursor: null,
    });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  test("rejects a page that is missing required fields", () => {
    expect(() =>
      parseDirectoryListResponse({ items: [{ token: "tok_1" }], nextCursor: null }),
    ).toThrow();
    expect(() => parseDirectoryListResponse({ items: "nope" })).toThrow();
  });
});

describe("parseDirectoryPayloadResponse", () => {
  test("accepts a public payload", () => {
    expect(parseDirectoryPayloadResponse(payload).name).toBe("Notify Discord");
  });

  test("rejects an untrusted payload", () => {
    expect(() => parseDirectoryPayloadResponse({ ...payload, format: "other" })).toThrow();
    expect(() => parseDirectoryPayloadResponse({ ...payload, graph: { nodes: "nope" } })).toThrow();
  });
});
