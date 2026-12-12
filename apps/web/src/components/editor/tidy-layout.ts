import type { FlowEdge, FlowNode } from "./graph-model";

type Position = { x: number; y: number };

const fallbackWidth = 224;
const fallbackHeight = 56;
const layerGap = 80;
const siblingGap = 48;
const componentGap = 96;

function widthOf(node: FlowNode) {
  return node.measured?.width ?? node.width ?? fallbackWidth;
}

function heightOf(node: FlowNode) {
  return node.measured?.height ?? node.height ?? fallbackHeight;
}

function byPosition(a: FlowNode, b: FlowNode) {
  return a.position.y - b.position.y || a.position.x - b.position.x;
}

function componentsOf(nodes: FlowNode[], edges: FlowEdge[]) {
  const root = new Map(nodes.map((node) => [node.id, node.id]));
  const find = (id: string): string => {
    const parent = root.get(id)!;
    if (parent === id) return id;
    const top = find(parent);
    root.set(id, top);
    return top;
  };
  for (const edge of edges) root.set(find(edge.source), find(edge.target));
  const groups = new Map<string, FlowNode[]>();
  for (const node of [...nodes].sort(byPosition)) {
    const key = find(node.id);
    groups.set(key, [...(groups.get(key) ?? []), node]);
  }
  return [...groups.values()];
}

function layersOf(nodes: FlowNode[], edges: FlowEdge[]) {
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  for (const edge of edges) incoming.set(edge.target, incoming.get(edge.target)! + 1);
  const depth = new Map(nodes.map((node) => [node.id, 0]));
  const queue = nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const edge of edges) {
      if (edge.source !== id) continue;
      depth.set(edge.target, Math.max(depth.get(edge.target)!, depth.get(id)! + 1));
      incoming.set(edge.target, incoming.get(edge.target)! - 1);
      if (incoming.get(edge.target) === 0) queue.push(edge.target);
    }
  }
  const layers: FlowNode[][] = [];
  for (const node of nodes) {
    const index = depth.get(node.id)!;
    layers[index] = [...(layers[index] ?? []), node];
  }
  return layers.filter(Boolean);
}

function orderLayers(layers: FlowNode[][], edges: FlowEdge[]) {
  const rank = new Map<string, number>();
  return layers.map((layer) => {
    const weighted = layer.map((node, index) => {
      const parents = edges
        .filter((edge) => edge.target === node.id && rank.has(edge.source))
        .map((edge) => rank.get(edge.source)!);
      const weight =
        parents.length > 0
          ? parents.reduce((sum, value) => sum + value, 0) / parents.length
          : index;
      return { node, weight, index };
    });
    weighted.sort((a, b) => a.weight - b.weight || a.index - b.index);
    weighted.forEach(({ node }, index) => rank.set(node.id, index));
    return weighted.map(({ node }) => node);
  });
}

export function tidyLayout(nodes: FlowNode[], edges: FlowEdge[]) {
  const positions = new Map<string, Position>();
  if (nodes.length === 0) return positions;
  const ids = new Set(nodes.map((node) => node.id));
  const links = edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
  const originX = Math.min(...nodes.map((node) => node.position.x));
  let top = Math.min(...nodes.map((node) => node.position.y));

  for (const component of componentsOf(nodes, links)) {
    const layers = orderLayers(layersOf(component, links), links);
    const heights = layers.map(
      (layer) =>
        layer.reduce((sum, node) => sum + heightOf(node), 0) + siblingGap * (layer.length - 1),
    );
    const tallest = Math.max(...heights);
    let x = originX;
    layers.forEach((layer, index) => {
      let y = top + (tallest - heights[index]) / 2;
      for (const node of layer) {
        positions.set(node.id, { x: Math.round(x), y: Math.round(y) });
        y += heightOf(node) + siblingGap;
      }
      x += Math.max(...layer.map(widthOf)) + layerGap;
    });
    top += tallest + componentGap;
  }

  return positions;
}
