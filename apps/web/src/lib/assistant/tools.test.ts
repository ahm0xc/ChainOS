import { describe, expect, test } from "bun:test";

import "~/lib/runner/test-database";

import type { ToolGroup } from "./tools";

const { mcpTools } = await import("~/lib/mcp/server");
const {
  assistantToolsWith,
  groupsOpenedBy,
  loadToolName,
  needsApproval,
  parseArguments,
  providerToolsFor,
  storedArguments,
  toolNamed,
} = await import("./tools");

const everyGroup: ToolGroup[] = [
  "testing",
  "workflow_extras",
  "data",
  "plugins",
  "templates",
  "account",
];

function namesOf(loaded: ToolGroup[]) {
  return providerToolsFor(new Set(loaded)).map((tool) => tool.function.name);
}

function approvalOf(name: string) {
  const tool = toolNamed(name);
  if (!tool) throw new Error(`No tool named ${name}`);
  return needsApproval(tool);
}

describe("assistant tools", () => {
  test("every MCP tool is offered with an object schema once its group is loaded", () => {
    const tools = providerToolsFor(new Set(everyGroup));
    expect(tools.map((tool) => tool.function.name).sort()).toEqual(
      [...mcpTools.map((tool) => tool.name), loadToolName].sort(),
    );
    for (const tool of tools) {
      expect(tool.function.parameters).toMatchObject({ type: "object" });
    }
  });

  test("web search is an assistant tool and never an MCP tool", () => {
    expect(mcpTools.map((tool) => tool.name)).not.toContain("web_search");
    expect(assistantToolsWith(false)).toEqual(mcpTools);
    const names = assistantToolsWith(true).map((tool) => tool.name);
    expect(names).toEqual([...mcpTools.map((tool) => tool.name), "web_search"]);
  });

  test("only the core tools are sent until a group is loaded", () => {
    const core = namesOf([]);
    expect(core).toContain("edit_workflow");
    expect(core).toContain(loadToolName);
    expect(core).not.toContain("import_template_file");
    expect(namesOf(["templates"])).toContain("import_template_file");
    expect(namesOf(["templates"]).slice(0, core.length)).toEqual(core);
  });

  test("a group opens when it is loaded or one of its tools is called", () => {
    expect(
      groupsOpenedBy({ name: loadToolName, arguments: '{"groups":["data","plugins"]}' }),
    ).toEqual(["data", "plugins"]);
    expect(groupsOpenedBy({ name: "test_node", arguments: "{}" })).toEqual(["testing"]);
    expect(groupsOpenedBy({ name: "get_run", arguments: "{}" })).toEqual([]);
    expect(groupsOpenedBy({ name: loadToolName, arguments: '{"groups":["nope"]}' })).toEqual([]);
  });

  test("the prompt stays small", () => {
    const size = JSON.stringify(providerToolsFor(new Set())).length;
    expect(size).toBeLessThan(40_000);
    expect(JSON.stringify(providerToolsFor(new Set())).includes("outlook-calendar")).toBe(false);
  });

  test("reading and building run without approval", () => {
    for (const name of [
      "list_projects",
      "get_run",
      "create_workflow",
      "edit_workflow",
      "run_workflow",
      "test_node",
    ]) {
      expect(approvalOf(name)).toBe(false);
    }
  });

  test("risky actions wait for approval", () => {
    for (const name of [
      "publish_workflow",
      "set_workflow_active",
      "trash_workflow",
      "purge_project",
      "replace_workflow_graph",
      "set_secret",
      "install_plugin",
      "share_workflow",
      "delete_storage_key",
    ]) {
      expect(approvalOf(name)).toBe(true);
    }
  });

  test("read-only tools in an approval scope still run freely", () => {
    expect(approvalOf("export_template")).toBe(false);
    expect(approvalOf("check_template_text")).toBe(false);
  });

  test("secret values are hidden before a call is kept", () => {
    const kept = storedArguments(
      "set_secret",
      JSON.stringify({ project: "a", name: "KEY", value: "s3cret" }),
    );
    expect(kept).not.toContain("s3cret");
    expect(parseArguments(kept)).toMatchObject({ name: "KEY", value: "[hidden]" });
    expect(
      storedArguments(
        "set_secrets",
        JSON.stringify({ project: "a", secrets: [{ name: "K", value: "s3cret" }] }),
      ),
    ).not.toContain("s3cret");
  });

  test("arguments that are not an object are refused", () => {
    expect(parseArguments("[1]")).toBeNull();
    expect(parseArguments("{oops")).toBeNull();
    expect(parseArguments("")).toEqual({});
  });
});
