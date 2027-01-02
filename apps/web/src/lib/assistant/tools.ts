import type { JsonValue } from "@repo/engine/graph";
import { z } from "zod";

import { assistantClientId, hideSecretArguments } from "~/lib/mcp/activity";
import { activityLogEnabled } from "~/lib/mcp/context";
import type { McpContext } from "~/lib/mcp/context";
import { runTool } from "~/lib/mcp/define-tool";
import type { ToolDefinition } from "~/lib/mcp/define-tool";
import { mcpScopes } from "~/lib/mcp/scopes";
import type { McpScope } from "~/lib/mcp/scopes";
import { mcpTools } from "~/lib/mcp/server";

import { maxToolResultChars, webSearchApiKey } from "./config";
import type { ProviderTool } from "./provider";
import { webSearchTool } from "./web-search";

export function assistantToolsWith(webSearch: boolean) {
  return webSearch ? [...mcpTools, webSearchTool] : mcpTools;
}

const assistantTools = assistantToolsWith(webSearchApiKey !== null);

const toolsByName = new Map(assistantTools.map((tool) => [tool.name, tool]));

const approvalScopes: ReadonlySet<McpScope> = new Set(["chainos:secrets", "chainos:share"]);
const approvalTools: ReadonlySet<string> = new Set(["publish_workflow", "set_workflow_active"]);

export function toolNamed(name: string) {
  return toolsByName.get(name) ?? null;
}

export function changesData(tool: ToolDefinition) {
  return tool.annotations?.readOnlyHint !== true;
}

export function needsApproval(tool: ToolDefinition) {
  if (!changesData(tool)) return false;
  return (
    tool.annotations?.destructiveHint !== false ||
    approvalScopes.has(tool.scope) ||
    approvalTools.has(tool.name)
  );
}

export const loadToolName = "load_tools";

const toolGroups = {
  testing: {
    summary: "Test one node, replay or resume a run, and catch a test webhook or form request",
    tools: [
      "test_node",
      "get_node_test_input",
      "listen_for_test_request",
      "replay_run",
      "resume_run",
    ],
  },
  workflow_extras: {
    summary: "Duplicate or move a workflow, set its error workflow, or overwrite its whole graph",
    tools: ["duplicate_workflow", "move_workflow", "set_error_workflow", "replace_workflow_graph"],
  },
  data: {
    summary: "Save or delete project secrets, and read or change stored values",
    tools: [
      "set_secret",
      "set_secrets",
      "delete_secret",
      "list_storage",
      "get_storage_value",
      "set_storage_value",
      "delete_storage_key",
    ],
  },
  plugins: {
    summary: "Install, update, test or remove a plugin or saved credential",
    tools: ["install_plugin", "update_plugin", "test_plugin", "remove_plugin"],
  },
  templates: {
    summary: "Browse, import, export, share and publish templates and workflow files",
    tools: [
      "list_templates",
      "get_template",
      "get_workflow_template_state",
      "browse_templates",
      "get_shared_template",
      "import_template",
      "import_template_file",
      "update_template_details",
      "check_template_text",
      "share_workflow",
      "update_template_version",
      "set_template_shared",
      "set_template_listing",
      "reset_template_link",
      "delete_template",
      "export_template",
      "export_workflow",
    ],
  },
  account: {
    summary: "Read or change account settings, and list, restore or permanently delete trash",
    tools: [
      "get_settings",
      "update_settings",
      "list_trash",
      "restore_project",
      "restore_workflow",
      "purge_project",
      "purge_workflow",
    ],
  },
} as const satisfies Record<string, { summary: string; tools: readonly string[] }>;

export type ToolGroup = keyof typeof toolGroups;

const groupNames = Object.keys(toolGroups) as ToolGroup[];
const [firstGroup, ...otherGroups] = groupNames;

const groupByTool = new Map<string, ToolGroup>(
  groupNames.flatMap((group) => toolGroups[group].tools.map((name) => [name, group] as const)),
);

const loadInput = z.object({
  groups: z.array(z.enum([firstGroup ?? "testing", ...otherGroups])).min(1),
});

const largeEnum = 40;

const sharedFields: Record<string, Record<string, unknown>> = {
  create_workflow: {
    operations: {
      type: "array",
      minItems: 1,
      maxItems: 100,
      items: { type: "object" },
      description: "The same operations edit_workflow takes, applied in order, all or nothing.",
    },
  },
};

function withoutLargeEnums(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(withoutLargeEnums);
  if (!schema || typeof schema !== "object") return schema;
  const entries = Object.entries(schema).filter(
    ([key, value]) => !(key === "enum" && Array.isArray(value) && value.length > largeEnum),
  );
  return Object.fromEntries(entries.map(([key, value]) => [key, withoutLargeEnums(value)]));
}

function parametersOf(input: z.ZodType, shared?: Record<string, unknown>) {
  const { $schema: _, ...schema } = z.toJSONSchema(input, { io: "input", unrepresentable: "any" });
  if (!shared) return withoutLargeEnums(schema);
  return withoutLargeEnums({ ...schema, properties: { ...schema.properties, ...shared } });
}

function providerTool(tool: ToolDefinition): ProviderTool {
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: parametersOf(tool.input, sharedFields[tool.name]),
    },
  };
}

const loadTool: ProviderTool = {
  type: "function",
  function: {
    name: loadToolName,
    description: [
      "Make more tools available. The tools below are not loaded yet; load a group before you need one of its tools.",
      ...groupNames.map(
        (group) =>
          `- ${group}: ${toolGroups[group].summary} (${toolGroups[group].tools.join(", ")}).`,
      ),
    ].join("\n"),
    parameters: parametersOf(loadInput),
  },
};

const coreTools = [
  ...assistantTools.filter((tool) => !groupByTool.has(tool.name)).map(providerTool),
  loadTool,
];

const groupTools = new Map(
  groupNames.map((group) => [
    group,
    assistantTools.filter((tool) => groupByTool.get(tool.name) === group).map(providerTool),
  ]),
);

export function providerToolsFor(loaded: ReadonlySet<ToolGroup>) {
  return [
    ...coreTools,
    ...groupNames
      .filter((group) => loaded.has(group))
      .flatMap((group) => groupTools.get(group) ?? []),
  ];
}

export function groupsOpenedBy(call: { name: string; arguments: string }): ToolGroup[] {
  if (call.name !== loadToolName) {
    const group = groupByTool.get(call.name);
    return group ? [group] : [];
  }
  const parsed = loadInput.safeParse(parseArguments(call.arguments));
  return parsed.success ? parsed.data.groups : [];
}

export function loadTools(argumentText: string): { ok: boolean; content: string } {
  const parsed = loadInput.safeParse(parseArguments(argumentText));
  if (!parsed.success) {
    return { ok: false, content: `Invalid arguments. Pass groups from: ${groupNames.join(", ")}.` };
  }
  const names = parsed.data.groups.flatMap((group) => toolGroups[group].tools);
  return { ok: true, content: `Loaded. You can now call: ${names.join(", ")}.` };
}

export function assistantContext(userId: string): McpContext {
  let logActivity: Promise<boolean> | undefined;
  return {
    userId,
    clientId: assistantClientId,
    scopes: new Set(mcpScopes),
    logActivity: () => {
      logActivity ??= activityLogEnabled(userId).catch(() => true);
      return logActivity;
    },
  };
}

export function parseArguments(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text.trim() || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function shownArguments(name: string, text: string) {
  return hideSecretArguments(name, parseArguments(text) ?? {}) as Record<string, JsonValue>;
}

export function storedArguments(name: string, text: string) {
  const parsed = parseArguments(text);
  return parsed ? JSON.stringify(hideSecretArguments(name, parsed)) : text;
}

function clip(text: string) {
  if (text.length <= maxToolResultChars) return text;
  return `${text.slice(0, maxToolResultChars)}\n[The result was cut off at ${maxToolResultChars} of ${text.length} characters. Ask for less at a time.]`;
}

export async function callTool(
  context: McpContext,
  tool: ToolDefinition,
  argumentText: string,
): Promise<{ ok: boolean; content: string }> {
  const raw = parseArguments(argumentText);
  if (!raw) return { ok: false, content: "The arguments were not a JSON object." };
  const parsed = tool.input.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, content: clip(`Invalid arguments. ${z.prettifyError(parsed.error)}`) };
  }
  const outcome = await runTool(context, tool, parsed.data);
  if (!outcome.ok) return { ok: false, content: clip(outcome.error) };
  return { ok: true, content: clip(JSON.stringify(outcome.structured)) };
}
