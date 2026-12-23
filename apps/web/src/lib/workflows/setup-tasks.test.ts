import { describe, expect, test } from "bun:test";

import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";

import { exampleValuesOf, fillExampleValue, installOfSecret, setupTasksOf } from "./setup-tasks";

function nodeWith(id: string, type: string, config: Record<string, JsonValue>) {
  return { id, key: id, type, position: { x: 0, y: 0 }, config } as WorkflowGraph["nodes"][number];
}

function tasksOf(
  nodes: WorkflowGraph["nodes"],
  rest: Partial<Omit<Parameters<typeof setupTasksOf>[0], "graph">> = {},
) {
  return setupTasksOf({ graph: { nodes, edges: [] }, installed: [], secretNames: [], ...rest });
}

const readRows = nodeWith("read", "sheets.get_rows", { spreadsheetId: "YOUR_SPREADSHEET_ID" });
const appendRow = nodeWith("append", "sheets.append_row", { spreadsheetId: "YOUR_SPREADSHEET_ID" });
const account = { id: "one", plugin: "sheets", type: "account", name: "Sheets" };

describe("connections", () => {
  test("groups the nodes that need the same plugin", () => {
    const [connection, ...others] = tasksOf([readRows, appendRow]).connections;
    expect(others).toEqual([]);
    expect(connection?.nodes.map((node) => node.key)).toEqual(["read", "append"]);
    expect(connection?.options).toEqual([]);
  });

  test("offers plugins the project already has", () => {
    const [connection] = tasksOf([readRows], { installed: [account] }).connections;
    expect(connection?.options).toEqual([account]);
  });

  test("is done once the node points at an installed plugin", () => {
    const connected = nodeWith("read", "sheets.get_rows", { plugin: "one" });
    expect(tasksOf([connected], { installed: [account] }).count).toBe(0);
    expect(tasksOf([connected]).connections).toHaveLength(1);
  });
});

describe("secrets", () => {
  const request = nodeWith("call", "http_request", {
    url: "https://api.acme.dev/{{ secrets.ACME_TOKEN }}",
  });

  test("lists the ones the project does not have", () => {
    expect(tasksOf([request]).secrets).toEqual(["ACME_TOKEN"]);
    expect(tasksOf([request], { secretNames: ["ACME_TOKEN"] }).secrets).toEqual([]);
  });

  test("knows which guide belongs to a common secret", () => {
    expect(installOfSecret("DISCORD_WEBHOOK_URL")?.plugin.id).toBe("discord");
    expect(installOfSecret("ACME_TOKEN")).toBeNull();
  });
});

describe("example values", () => {
  test("asks once for a value used by several nodes and fills it everywhere", () => {
    const [example, ...others] = exampleValuesOf([readRows, appendRow]);
    expect(others).toEqual([]);
    expect(example?.places.map((place) => place.nodeId)).toEqual(["read", "append"]);
    for (const node of [readRows, appendRow]) {
      expect(fillExampleValue(node, example!, "abc123").spreadsheetId).toBe("abc123");
    }
  });

  test("leaves other nodes and the rest of the text alone", () => {
    const issue = nodeWith("issue", "github.create_issue", {
      repository: "https://github.com/your-org/your-repo",
      title: "Your turn",
    });
    const [example, ...others] = exampleValuesOf([issue]);
    expect(others).toEqual([]);
    expect(fillExampleValue(issue, example!, "acme/site")).toEqual({
      repository: "https://github.com/acme/site",
      title: "Your turn",
    });
    expect(fillExampleValue(readRows, example!, "acme/site")).toBe(readRows.config);
  });

  test("inserts replacement patterns literally", () => {
    const [example] = exampleValuesOf([readRows]);
    expect(fillExampleValue(readRows, example!, "$&$1").spreadsheetId).toBe("$&$1");
  });

  test("ignores real values and drops the ones the user keeps", () => {
    const real = nodeWith("read", "sheets.get_rows", { spreadsheetId: "1BxiMVs0XRA5nFMd" });
    expect(exampleValuesOf([real])).toEqual([]);
    expect(tasksOf([readRows], { keptExamples: ["YOUR_SPREADSHEET_ID"] }).examples).toEqual([]);
  });
});
