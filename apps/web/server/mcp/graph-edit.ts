import { defaultHandle, jsonSchema, nodeKeyPattern, renameKeyReferences } from "@repo/engine/graph";
import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";
import {
  defaultConfigOf,
  isTriggerType,
  nodeDefinitions,
  nodeOf,
  outputHandlesOf,
} from "@repo/engine/registry";
import { hasCycle } from "@repo/engine/validate";
import { z } from "zod";

import { missingInstallOf } from "#shared/plugins/availability.ts";
import type { InstalledKind } from "#shared/plugins/availability.ts";

import { randomToken } from "../id";

const columnGap = 280;
const rowGap = 140;

const nodeRef = z
  .string()
  .min(1)
  .describe(
    "A node id, or a node key such as http_1. Keys of nodes added earlier in the same call work too.",
  );

const configInput = z
  .record(z.string(), jsonSchema)
  .describe("Node settings. See list_node_types for the fields each node type takes.");

const positionInput = z.object({ x: z.number(), y: z.number() });

const [firstType, ...otherTypes] = nodeDefinitions.map((definition) => definition.type);
const nodeTypeInput = z.enum([firstType ?? "manual_trigger", ...otherTypes]);

export const graphOperation = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("add_node"),
    type: nodeTypeInput,
    key: z
      .string()
      .regex(nodeKeyPattern)
      .max(64)
      .optional()
      .describe(
        "Name used to read this node in expressions, as nodes.<key>. Generated when left out.",
      ),
    config: configInput.optional(),
    onError: z.enum(["stop", "continue"]).optional(),
    position: positionInput.optional(),
    after: z
      .object({
        node: nodeRef,
        handle: z
          .string()
          .optional()
          .describe(
            "Output to connect from: out for most nodes, true/false for If, each/done for Loop, a case id or default for Switch.",
          ),
      })
      .optional()
      .describe("Connect an existing node to this new one, and place the new node to its right."),
  }),
  z.object({
    op: z.literal("update_node"),
    node: nodeRef,
    key: z
      .string()
      .regex(nodeKeyPattern)
      .max(64)
      .optional()
      .describe("Rename the node. Expressions that read nodes.<old key> are rewritten."),
    config: configInput.optional(),
    replaceConfig: z
      .boolean()
      .optional()
      .describe("Replace the whole config instead of merging the given fields into it."),
    onError: z.enum(["stop", "continue"]).optional(),
    position: positionInput.optional(),
  }),
  z.object({ op: z.literal("remove_node"), node: nodeRef }),
  z.object({
    op: z.literal("connect"),
    from: nodeRef,
    handle: z.string().optional().describe("Output of the source node. Defaults to out."),
    to: nodeRef,
  }),
  z.object({
    op: z.literal("disconnect"),
    from: nodeRef,
    handle: z.string().optional(),
    to: nodeRef,
  }),
]);

export type GraphOperation = z.infer<typeof graphOperation>;

function edgeIdOf(source: string, sourceHandle: string, target: string) {
  return `${source}:${sourceHandle}->${target}`;
}

function uniqueKey(prefix: string, taken: Set<string>) {
  let index = 1;
  while (taken.has(`${prefix}_${index}`)) index++;
  return `${prefix}_${index}`;
}

function findNode(graph: WorkflowGraph, ref: string) {
  const node =
    graph.nodes.find((item) => item.id === ref) ?? graph.nodes.find((item) => item.key === ref);
  if (!node) throw new Error(`There is no node with the id or key ${ref}.`);
  return node;
}

function definitionOf(node: GraphNode) {
  const definition = nodeOf(node.type);
  if (!definition) throw new Error(`${node.key}: ${node.type} is not an available node type.`);
  return definition;
}

function checkConfig(node: GraphNode) {
  const parsed = definitionOf(node).config.safeParse(node.config);
  if (parsed.success) return;
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".") || "config";
  throw new Error(`${node.key}: ${field} is not valid. ${issue?.message ?? ""}`.trim());
}

function checkHandle(node: GraphNode, handle: string) {
  const handles = outputHandlesOf(node.type, node.config).map((item) => item.id);
  if (!handles.includes(handle)) {
    throw new Error(
      `${node.key} has no output named ${handle}. Use one of: ${handles.join(", ")}.`,
    );
  }
}

function connect(graph: WorkflowGraph, source: GraphNode, handle: string, target: GraphNode) {
  if (source.id === target.id) throw new Error("A node cannot connect to itself.");
  if (isTriggerType(target.type)) {
    throw new Error(`${target.key} is a trigger and cannot have an incoming connection.`);
  }
  checkHandle(source, handle);
  const id = edgeIdOf(source.id, handle, target.id);
  if (graph.edges.some((edge) => edge.id === id)) return;
  graph.edges.push({ id, source: source.id, sourceHandle: handle, target: target.id });
  if (hasCycle(graph)) {
    graph.edges.pop();
    throw new Error(
      `Connecting ${source.key} to ${target.key} would make a cycle. Use a Loop node to repeat steps.`,
    );
  }
}

function freePosition(graph: WorkflowGraph, after: GraphNode | null) {
  if (after) {
    const x = after.position.x + columnGap;
    const taken = graph.nodes.filter((node) => Math.abs(node.position.x - x) < columnGap / 2);
    let y = after.position.y;
    while (taken.some((node) => Math.abs(node.position.y - y) < rowGap / 2)) y += rowGap;
    return { x, y };
  }
  if (graph.nodes.length === 0) return { x: 0, y: 0 };
  const right = Math.max(...graph.nodes.map((node) => node.position.x));
  return { x: right + columnGap, y: 0 };
}

function mergeConfig(
  current: Record<string, JsonValue>,
  patch: Record<string, JsonValue> | undefined,
  replace: boolean,
) {
  if (!patch) return current;
  return replace ? patch : { ...current, ...patch };
}

export type EditResult = {
  graph: WorkflowGraph;
  changes: string[];
};

function missingPluginMessage(nodeType: string, installed: readonly InstalledKind[]) {
  const missing = missingInstallOf(nodeType, installed);
  return missing
    ? `${nodeType} needs a ${missing.label} plugin, which is not installed in this project. Install it with install_plugin, then try again.`
    : null;
}

export function missingPluginIssues(graph: WorkflowGraph, installed: readonly InstalledKind[]) {
  return graph.nodes.flatMap((node) => {
    const message = missingPluginMessage(node.type, installed);
    return message ? [{ nodeId: node.id, message: `${node.key}: ${message}` }] : [];
  });
}

export function applyOperations(
  source: WorkflowGraph,
  operations: GraphOperation[],
  installed?: readonly InstalledKind[],
): EditResult {
  const graph: WorkflowGraph = structuredClone(source);
  const changes: string[] = [];

  operations.forEach((operation, index) => {
    try {
      if (operation.op === "add_node") {
        const missing = installed ? missingPluginMessage(operation.type, installed) : null;
        if (missing) throw new Error(missing);
        const keys = new Set(graph.nodes.map((node) => node.key));
        const key = operation.key ?? uniqueKey(nodeOf(operation.type)?.keyPrefix ?? "node", keys);
        if (keys.has(key)) throw new Error(`Another node already uses the key ${key}.`);
        const parent = operation.after ? findNode(graph, operation.after.node) : null;
        const node: GraphNode = {
          id: randomToken(8),
          type: operation.type,
          key,
          position: operation.position ?? freePosition(graph, parent),
          config: { ...defaultConfigOf(operation.type), ...operation.config },
          onError: operation.onError ?? "stop",
        };
        checkConfig(node);
        graph.nodes.push(node);
        if (parent) connect(graph, parent, operation.after?.handle ?? defaultHandle, node);
        changes.push(`Added ${node.key} (${operation.type}, id ${node.id}).`);
        return;
      }

      if (operation.op === "update_node") {
        const node = findNode(graph, operation.node);
        if (operation.key && operation.key !== node.key) {
          if (graph.nodes.some((item) => item.key === operation.key)) {
            throw new Error(`Another node already uses the key ${operation.key}.`);
          }
          const previousKey = node.key;
          for (const item of graph.nodes) {
            item.config = renameKeyReferences(item.config, previousKey, operation.key);
          }
          node.key = operation.key;
          changes.push(`Renamed ${previousKey} to ${node.key}.`);
        }
        node.config = mergeConfig(node.config, operation.config, operation.replaceConfig ?? false);
        if (operation.onError) node.onError = operation.onError;
        if (operation.position) node.position = operation.position;
        checkConfig(node);
        const handles = new Set(outputHandlesOf(node.type, node.config).map((item) => item.id));
        const dropped = graph.edges.filter(
          (edge) => edge.source === node.id && !handles.has(edge.sourceHandle),
        );
        graph.edges = graph.edges.filter((edge) => !dropped.includes(edge));
        changes.push(
          dropped.length > 0
            ? `Updated ${node.key} and removed ${dropped.length} connection(s) from outputs that no longer exist.`
            : `Updated ${node.key}.`,
        );
        return;
      }

      if (operation.op === "remove_node") {
        const node = findNode(graph, operation.node);
        graph.nodes = graph.nodes.filter((item) => item.id !== node.id);
        graph.edges = graph.edges.filter(
          (edge) => edge.source !== node.id && edge.target !== node.id,
        );
        changes.push(`Removed ${node.key}.`);
        return;
      }

      const from = findNode(graph, operation.from);
      const to = findNode(graph, operation.to);
      const handle = operation.handle ?? defaultHandle;

      if (operation.op === "connect") {
        connect(graph, from, handle, to);
        changes.push(`Connected ${from.key}.${handle} to ${to.key}.`);
        return;
      }

      const id = edgeIdOf(from.id, handle, to.id);
      if (!graph.edges.some((edge) => edge.id === id)) {
        throw new Error(`${from.key}.${handle} is not connected to ${to.key}.`);
      }
      graph.edges = graph.edges.filter((edge) => edge.id !== id);
      changes.push(`Disconnected ${from.key}.${handle} from ${to.key}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Operation ${index + 1} (${operation.op}) failed: ${message} No changes were saved.`,
      );
    }
  });

  return { graph, changes };
}

export function configIssues(graph: WorkflowGraph) {
  return graph.nodes.flatMap((node) => {
    try {
      checkConfig(node);
      return [];
    } catch (error) {
      return [{ nodeId: node.id, message: error instanceof Error ? error.message : String(error) }];
    }
  });
}
