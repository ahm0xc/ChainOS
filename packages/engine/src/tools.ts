import type { GraphNode, JsonValue, WorkflowGraph } from "./graph.ts";
import type { NodeTool, NodeToolResult } from "./plugins/contract.ts";
import type { RegisteredNode, Registry } from "./plugins/registry.ts";
import type { ToolApproval } from "./types.ts";

export const toolParameterTypes = [
  "string",
  "number",
  "integer",
  "boolean",
  "object",
  "array",
] as const;

export type ToolParameterType = (typeof toolParameterTypes)[number];

export type ToolParameter = {
  name: string;
  description: string;
  type: ToolParameterType;
  optional: boolean;
};

const fromAIPattern =
  /fromAI\(\s*(["'`])([A-Za-z_][\w-]{0,63})\1\s*(?:,\s*(["'`])((?:\\.|(?!\3)[^\\])*)\3\s*)?(?:,\s*(["'`])(\w+)\5\s*)?(,)?/g;

function stringsOf(value: JsonValue, into: string[] = []) {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsOf(item, into);
  else if (value && typeof value === "object") {
    for (const inner of Object.values(value)) stringsOf(inner, into);
  }
  return into;
}

function typeOf(value: string | undefined): ToolParameterType {
  return toolParameterTypes.find((type) => type === value?.toLowerCase()) ?? "string";
}

export function toolParametersOf(config: Record<string, JsonValue>): ToolParameter[] {
  const found = new Map<string, ToolParameter>();
  for (const text of stringsOf(config)) {
    if (!text.includes("fromAI")) continue;
    for (const match of text.matchAll(fromAIPattern)) {
      const name = match[2]!;
      const description = (match[4] ?? "").replace(/\\(.)/g, "$1").trim();
      const optional = match[7] !== undefined;
      const known = found.get(name);
      if (!known) {
        found.set(name, { name, description, type: typeOf(match[6]), optional });
        continue;
      }
      if (!known.description) known.description = description;
      if (match[6] && known.type === "string") known.type = typeOf(match[6]);
      known.optional = known.optional && optional;
    }
  }
  return [...found.values()];
}

export function toolSchemaOf(parameters: ToolParameter[]): { [key: string]: JsonValue } {
  const properties: { [key: string]: JsonValue } = {};
  for (const parameter of parameters) {
    properties[parameter.name] = {
      type: parameter.type,
      ...(parameter.type === "array" ? { items: {} } : {}),
      ...(parameter.description ? { description: parameter.description } : {}),
    };
  }
  return {
    type: "object",
    properties,
    required: parameters.filter((parameter) => !parameter.optional).map((item) => item.name),
  };
}

export function toolNodesOf(graph: WorkflowGraph, node: GraphNode, handle: string) {
  const ids = new Set(
    graph.edges
      .filter((edge) => edge.source === node.id && edge.sourceHandle === handle)
      .map((edge) => edge.target),
  );
  return graph.nodes.filter((candidate) => ids.has(candidate.id));
}

export function toolNodeIdsOf(graph: WorkflowGraph, registry: Registry) {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const ids = new Set<string>();
  for (const edge of graph.edges) {
    const source = byId.get(edge.source);
    const handle = source ? registry.nodeOf(source.type)?.toolHandle : null;
    if (handle && edge.sourceHandle === handle) ids.add(edge.target);
  }
  return ids;
}

export function createNodeTools(options: {
  graph: WorkflowGraph;
  node: GraphNode;
  definition: RegisteredNode;
  registry: Registry;
  call: (
    tool: GraphNode,
    args: { [key: string]: JsonValue },
    approval?: ToolApproval,
  ) => Promise<NodeToolResult>;
}): NodeTool[] {
  const { definition, registry } = options;
  if (!definition.toolHandle) return [];
  return toolNodesOf(options.graph, options.node, definition.toolHandle).map((tool) => {
    const toolDefinition = registry.nodeOf(tool.type);
    const label = toolDefinition?.label ?? tool.type;
    const summary = toolDefinition?.description ?? "";
    return {
      name: tool.key,
      nodeId: tool.id,
      description: summary ? `${label}. ${summary}` : label,
      parameters: toolSchemaOf(toolParametersOf(tool.config)),
      needsApproval: tool.needsApproval === true,
      call: (args, approval) => options.call(tool, args, approval),
    };
  });
}
