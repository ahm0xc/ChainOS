import { parseTemplate } from "@repo/engine/expressions";
import type { JsonValue } from "@repo/engine/graph";
import { mergeShapes, overlayShapes } from "@repo/engine/plugins";
import type { OutputShape } from "@repo/engine/plugins";
import { isTriggerType, nodeOf } from "@repo/engine/registry";

import { shapeOfCode, shapeOfExpression } from "./analyze";
import type { ExpressionScope, ScopeFunction } from "./analyze";
import type { NodeSample } from "./samples";

export type ScopeNode = {
  id: string;
  key: string;
  type: string;
  config: Record<string, JsonValue>;
};

export type ScopeEdge = { source: string; sourceHandle?: string | null; target: string };

export type ScopeInput = {
  nodeId: string;
  nodes: ScopeNode[];
  edges: ScopeEdge[];
  secretNames: string[];
  samples: Record<string, NodeSample>;
};

const unknownShape: OutputShape = { type: "unknown" };
const dateShape: OutputShape = { type: "string", example: "2026-01-15" };

const helperFunctions: ScopeFunction[] = [
  {
    name: "today",
    signature: "today()",
    description: "Today’s date as YYYY-MM-DD.",
    returns: dateShape,
  },
  {
    name: "daysAgo",
    signature: "daysAgo(days)",
    description: "The date a number of days before today, as YYYY-MM-DD.",
    returns: dateShape,
  },
  {
    name: "monthStart",
    signature: "monthStart(monthsAgo)",
    description:
      "The first day of this month, or of a month before it. monthStart(1) is last month.",
    returns: dateShape,
  },
  {
    name: "monthEnd",
    signature: "monthEnd(monthsAgo)",
    description: "The last day of this month, or of a month before it. monthEnd(1) is last month.",
    returns: dateShape,
  },
];

function soleExpression(text: JsonValue | undefined) {
  if (typeof text !== "string") return null;
  const parts = parseTemplate(text);
  const [only] = parts;
  return parts.length === 1 && only?.kind === "expression" ? only.value : null;
}

function reachableFrom(starts: string[], edges: ScopeEdge[]) {
  const seen = new Set<string>(starts);
  const stack = [...starts];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const edge of edges) {
      if (edge.source !== current || seen.has(edge.target)) continue;
      seen.add(edge.target);
      stack.push(edge.target);
    }
  }
  return seen;
}

function upstreamOf(nodeId: string, edges: ScopeEdge[]) {
  const seen = new Set<string>();
  const stack = [nodeId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const edge of edges) {
      if (edge.target !== current || seen.has(edge.source)) continue;
      seen.add(edge.source);
      stack.push(edge.source);
    }
  }
  seen.delete(nodeId);
  return seen;
}

function withDescription(shape: OutputShape, description: string): OutputShape {
  return shape.description ? shape : { ...shape, description };
}

export function createScopeBuilder(input: Omit<ScopeInput, "nodeId">) {
  const { nodes, edges, secretNames, samples } = input;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const scopes = new Map<string, ExpressionScope>();
  const building = new Set<string>();

  function inferredShape(node: ScopeNode, declared: OutputShape | null): OutputShape | null {
    if (node.type === "code" && typeof node.config.code === "string") {
      const returned = shapeOfCode(node.config.code, scopeOf(node.id));
      return returned.type === "unknown" ? declared : returned;
    }
    if (node.type !== "set" || node.config.mode === "json" || declared?.type !== "object") {
      return declared;
    }
    const pairs = Array.isArray(node.config.fields) ? node.config.fields : [];
    const fields = { ...declared.fields };
    for (const pair of pairs) {
      if (!pair || typeof pair !== "object" || Array.isArray(pair)) continue;
      const key = typeof pair.key === "string" ? pair.key.trim() : "";
      const expression = soleExpression(pair.value);
      if (!key || !expression || !fields[key]) continue;
      fields[key] = shapeOfExpression(expression, scopeOf(node.id));
    }
    return { ...declared, fields };
  }

  function shapeOfNode(node: ScopeNode): OutputShape {
    const definition = nodeOf(node.type);
    const declared = inferredShape(node, definition?.outputShape(node.config) ?? null);
    const observed = samples[node.id]?.output ?? null;
    const shape =
      declared && observed
        ? overlayShapes(declared, observed)
        : (observed ?? declared ?? unknownShape);
    return withDescription(
      shape,
      definition ? `The output of ${definition.label}.` : "The output of this node.",
    );
  }

  function loopsBefore(upstream: Set<string>) {
    return nodes
      .filter((node) => node.type === "loop" && upstream.has(node.id))
      .map((node) => {
        const starts = edges
          .filter((edge) => edge.source === node.id && edge.sourceHandle === "each")
          .map((edge) => edge.target);
        return { node, body: reachableFrom(starts, edges) };
      });
  }

  // A node after a loop's Done output can read what the nodes inside the loop
  // returned on the last pass, although no connection leads from them to it.
  function availableTo(nodeId: string, upstream: Set<string>) {
    const after = reachableFrom([nodeId], edges);
    const available = new Set(upstream);
    for (const loop of loopsBefore(upstream)) {
      for (const id of loop.body) {
        if (!after.has(id)) available.add(id);
      }
    }
    return available;
  }

  function loopShape(nodeId: string, upstream: Set<string>): OutputShape | null {
    const loops = loopsBefore(upstream)
      .filter((loop) => loop.body.has(nodeId))
      .sort((a, b) => a.body.size - b.body.size);
    const [inner] = loops;
    if (!inner) return null;
    const observed = samples[inner.node.id]?.input?.fields?.items;
    const expression = soleExpression(inner.node.config.items);
    const list =
      observed?.type === "list"
        ? observed
        : expression
          ? shapeOfExpression(expression, scopeOf(inner.node.id))
          : unknownShape;
    const item = list.type === "list" ? (list.items ?? unknownShape) : unknownShape;
    return {
      type: "object",
      description: `The current pass of the loop ${inner.node.key}.`,
      fields: {
        item: withDescription(item, "The item this pass of the loop is working on."),
        index: {
          type: "number",
          description: "The position of the item, starting at 0.",
          example: 0,
        },
      },
    };
  }

  function triggerShape(upstream: Set<string>): OutputShape {
    const triggers = nodes.filter((node) => isTriggerType(node.type));
    const connected = triggers.filter((node) => upstream.has(node.id));
    const used = connected.length > 0 ? connected : triggers;
    let shape: OutputShape | null = null;
    for (const node of used) {
      const next = shapeOfNode(node);
      shape = shape ? mergeShapes(shape, next) : next;
    }
    return { ...(shape ?? unknownShape), description: "What started this run." };
  }

  function scopeOf(nodeId: string): ExpressionScope {
    const cached = scopes.get(nodeId);
    if (cached) return cached;
    if (building.has(nodeId)) return { roots: {}, functions: helperFunctions, unreachable: {} };
    building.add(nodeId);
    const upstream = upstreamOf(nodeId, edges);
    const available = availableTo(nodeId, upstream);
    const self = byId.get(nodeId);
    const outputs: Record<string, OutputShape> = {};
    const unreachable: Record<string, string> = {};
    for (const node of nodes) {
      if (isTriggerType(node.type)) continue;
      if (node.id === nodeId) {
        unreachable[node.key] = `${node.key} is this node. A node cannot read its own output.`;
      } else if (available.has(node.id)) {
        outputs[node.key] = shapeOfNode(node);
      } else {
        unreachable[node.key] =
          `${node.key} does not run before ${self?.key ?? "this node"}, so its output is not ready here.`;
      }
    }
    const loop = loopShape(nodeId, upstream);
    const scope: ExpressionScope = {
      roots: {
        trigger: triggerShape(upstream),
        nodes: {
          type: "object",
          fields: outputs,
          description: "The output of every node that ran before this one.",
        },
        secrets: {
          type: "object",
          description: "The project’s secrets. Their values stay hidden in run logs.",
          fields: Object.fromEntries(
            secretNames.map((name) => [
              name,
              { type: "string", description: "A secret. Its value stays hidden in run logs." },
            ]),
          ),
        },
        ...(loop ? { loop } : {}),
      },
      functions: helperFunctions,
      unreachable,
    };
    building.delete(nodeId);
    scopes.set(nodeId, scope);
    return scope;
  }

  return scopeOf;
}

export function expressionScopeOf(input: ScopeInput): ExpressionScope {
  return createScopeBuilder(input)(input.nodeId);
}

export type ScopeSource = { get: () => ExpressionScope };

export function lazyScope(input: ScopeInput): ScopeSource {
  let scope: ExpressionScope | null = null;
  return {
    get: () => {
      scope ??= expressionScopeOf(input);
      return scope;
    },
  };
}
