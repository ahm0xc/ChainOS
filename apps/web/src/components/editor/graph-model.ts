import { defaultConfigOf, nodeCatalog } from '@repo/engine/catalog'
import { defaultHandle, isTriggerType } from '@repo/engine/graph'
import type { JsonValue, NodeType, WorkflowGraph } from '@repo/engine/graph'
import { hasCycle } from '@repo/engine/validate'
import type { Connection, Edge, Node } from '@xyflow/react'

export type FlowNodeData = {
  nodeType: NodeType
  key: string
  config: Record<string, JsonValue>
  onError: 'stop' | 'continue'
}

export type FlowNode = Node<FlowNodeData, 'workflow'>
export type FlowEdge = Edge

const idAlphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function shortId(length = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (byte) => idAlphabet[byte % idAlphabet.length]).join('')
}

export function edgeIdOf(source: string, sourceHandle: string, target: string) {
  return `${source}:${sourceHandle}->${target}`
}

export function toFlowNodes(graph: WorkflowGraph): FlowNode[] {
  return graph.nodes.map((node) => ({
    id: node.id,
    type: 'workflow',
    position: { x: node.position.x, y: node.position.y },
    data: {
      nodeType: node.type,
      key: node.key,
      config: node.config,
      onError: node.onError,
    },
  }))
}

export function toFlowEdges(graph: WorkflowGraph): FlowEdge[] {
  return graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    sourceHandle: edge.sourceHandle,
    target: edge.target,
  }))
}

export function toGraph(nodes: FlowNode[], edges: FlowEdge[]): WorkflowGraph {
  return {
    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.data.nodeType,
      key: node.data.key,
      position: {
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
      },
      config: node.data.config,
      onError: node.data.onError,
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      sourceHandle: edge.sourceHandle ?? defaultHandle,
      target: edge.target,
    })),
  }
}

export function uniqueKey(prefix: string, taken: Iterable<string>) {
  const keys = new Set(taken)
  let index = 1
  while (keys.has(`${prefix}_${index}`)) index++
  return `${prefix}_${index}`
}

export function createFlowNode(
  type: NodeType,
  position: { x: number; y: number },
  nodes: FlowNode[],
): FlowNode {
  return {
    id: shortId(),
    type: 'workflow',
    position,
    selected: true,
    data: {
      nodeType: type,
      key: uniqueKey(
        nodeCatalog[type].keyPrefix,
        nodes.map((node) => node.data.key),
      ),
      config: defaultConfigOf(type),
      onError: 'stop',
    },
  }
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function rewriteValue(value: JsonValue, rewrite: (text: string) => string): JsonValue {
  if (typeof value === 'string') return rewrite(value)
  if (Array.isArray(value)) return value.map((item) => rewriteValue(item, rewrite))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([name, inner]) => [name, rewriteValue(inner, rewrite)]),
    )
  }
  return value
}

export function renameNodeKey(
  nodes: FlowNode[],
  nodeId: string,
  nextKey: string,
): FlowNode[] {
  const previousKey = nodes.find((node) => node.id === nodeId)?.data.key
  if (!previousKey || previousKey === nextKey) return nodes
  const escaped = escapeRegExp(previousKey)
  const dotted = new RegExp(`\\bnodes\\.${escaped}(?![a-zA-Z0-9_])`, 'g')
  const bracketed = new RegExp(`\\bnodes\\[(['"])${escaped}\\1\\]`, 'g')
  const rewrite = (text: string) =>
    text
      .replace(dotted, `nodes.${nextKey}`)
      .replace(bracketed, (_match, quote: string) => `nodes[${quote}${nextKey}${quote}]`)
  return nodes.map((node) => ({
    ...node,
    data: {
      ...node.data,
      key: node.id === nodeId ? nextKey : node.data.key,
      config: rewriteValue(node.data.config, rewrite) as Record<string, JsonValue>,
    },
  }))
}

export function upstreamNodeIds(nodeId: string, edges: FlowEdge[]) {
  const seen = new Set<string>()
  const stack = [nodeId]
  while (stack.length > 0) {
    const current = stack.pop()!
    for (const edge of edges) {
      if (edge.target !== current || seen.has(edge.source)) continue
      seen.add(edge.source)
      stack.push(edge.source)
    }
  }
  seen.delete(nodeId)
  return seen
}

export function isConnectionAllowed(
  connection: Connection | FlowEdge,
  nodes: FlowNode[],
  edges: FlowEdge[],
) {
  if (connection.source === connection.target) return false
  const target = nodes.find((node) => node.id === connection.target)
  if (!target || isTriggerType(target.data.nodeType)) return false
  const sourceHandle = connection.sourceHandle ?? defaultHandle
  const id = edgeIdOf(connection.source, sourceHandle, connection.target)
  if (edges.some((edge) => edge.id === id)) return false
  const next = toGraph(nodes, [
    ...edges,
    { id, source: connection.source, sourceHandle, target: connection.target },
  ])
  return !hasCycle(next)
}

export function triggerNodesOf(nodes: FlowNode[]) {
  return nodes.filter((node) => isTriggerType(node.data.nodeType))
}
