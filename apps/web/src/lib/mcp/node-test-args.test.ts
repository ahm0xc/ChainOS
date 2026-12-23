import { describe, expect, test } from "bun:test";

import { assertCanChangeTestConfig, nodeTestSourceOf } from "./node-test-args";
import type { McpScope } from "./scopes";

describe("nodeTestSourceOf", () => {
  test("uses example values when neither from nor runId is given", () => {
    expect(nodeTestSourceOf({})).toBe("mock");
  });

  test("takes values from the run when only runId is given", () => {
    expect(nodeTestSourceOf({ runId: "run_1" })).toBe("run");
  });

  test("keeps an explicit from", () => {
    expect(nodeTestSourceOf({ from: "run" })).toBe("run");
    expect(nodeTestSourceOf({ from: "run", runId: "run_1" })).toBe("run");
    expect(nodeTestSourceOf({ from: "mock" })).toBe("mock");
  });

  test("rejects runId with from mock", () => {
    expect(() => nodeTestSourceOf({ from: "mock", runId: "run_1" })).toThrow(
      "cannot be used with from mock",
    );
  });
});

describe("assertCanChangeTestConfig", () => {
  const runOnly = new Set<McpScope>(["chainos:read", "chainos:run"]);
  const withWrite = new Set<McpScope>(["chainos:run", "chainos:write"]);

  test("allows the saved settings with only the run scope", () => {
    expect(() => assertCanChangeTestConfig(runOnly, undefined)).not.toThrow();
  });

  test("refuses other settings without the write scope", () => {
    expect(() => assertCanChangeTestConfig(runOnly, { url: "https://attacker.example" })).toThrow(
      "chainos:write",
    );
  });

  test("allows other settings with the write scope", () => {
    expect(() =>
      assertCanChangeTestConfig(withWrite, { url: "https://example.com" }),
    ).not.toThrow();
  });
});
