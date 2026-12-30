import type { JsonValue } from "@repo/engine/graph";

export type ScopeNode = {
  id: string;
  key: string;
  type: string;
  config: Record<string, JsonValue>;
};

export type ScopeEdge = {
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
};

export type LoopBody<Node extends ScopeNode> = { node: Node; body: Set<string> };

export function reachableFrom(starts: string[], edges: ScopeEdge[]) {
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

export function upstreamOf(nodeId: string, edges: ScopeEdge[]) {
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

export function loopsBefore<Node extends ScopeNode>(
  nodes: Node[],
  edges: ScopeEdge[],
  upstream: Set<string>,
): LoopBody<Node>[] {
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
export function availableTo(
  nodeId: string,
  nodes: ScopeNode[],
  edges: ScopeEdge[],
  upstream: Set<string>,
) {
  const after = reachableFrom([nodeId], edges);
  const available = new Set(upstream);
  for (const loop of loopsBefore(nodes, edges, upstream)) {
    for (const id of loop.body) {
      if (!after.has(id)) available.add(id);
    }
  }
  return available;
}

export function enclosingLoopOf<Node extends ScopeNode>(
  nodeId: string,
  nodes: Node[],
  edges: ScopeEdge[],
  upstream: Set<string>,
): Node | null {
  const [inner] = loopsBefore(nodes, edges, upstream)
    .filter((loop) => loop.body.has(nodeId))
    .sort((a, b) => a.body.size - b.body.size);
  return inner?.node ?? null;
}
