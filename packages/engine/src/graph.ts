import { z } from 'zod'

export const nodeTypes = [
  'manual_trigger',
  'webhook_trigger',
  'schedule_trigger',
  'http_request',
  'code',
  'set',
  'if',
  'switch',
  'loop',
  'wait',
  'respond_webhook',
  'run_workflow',
  'storage',
] as const

export type NodeType = (typeof nodeTypes)[number]

export const triggerNodeTypes = [
  'manual_trigger',
  'webhook_trigger',
  'schedule_trigger',
] as const

export type TriggerNodeType = (typeof triggerNodeTypes)[number]

export const defaultHandle = 'out'

export const nodeKeyPattern = /^[a-zA-Z_][a-zA-Z0-9_]*$/

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

export const jsonSchema: z.ZodType<JsonValue> = z.json()

export const graphNodeSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(nodeTypes),
  key: z.string().regex(nodeKeyPattern).max(64),
  position: z.object({ x: z.number(), y: z.number() }),
  config: z.record(z.string(), jsonSchema),
  onError: z.enum(['stop', 'continue']).default('stop'),
})

export const graphEdgeSchema = z.object({
  id: z.string().min(1).max(160),
  source: z.string().min(1).max(64),
  sourceHandle: z.string().min(1).max(64).default(defaultHandle),
  target: z.string().min(1).max(64),
})

export const workflowGraphSchema = z.object({
  nodes: z.array(graphNodeSchema).max(200),
  edges: z.array(graphEdgeSchema).max(600),
})

export type GraphNode = z.infer<typeof graphNodeSchema>
export type GraphEdge = z.infer<typeof graphEdgeSchema>
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>

export const emptyGraph: WorkflowGraph = { nodes: [], edges: [] }

export function isTriggerType(type: NodeType): type is TriggerNodeType {
  return (triggerNodeTypes as readonly string[]).includes(type)
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function rewriteStrings(value: JsonValue, rewrite: (text: string) => string): JsonValue {
  if (typeof value === 'string') return rewrite(value)
  if (Array.isArray(value)) return value.map((item) => rewriteStrings(item, rewrite))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([name, inner]) => [name, rewriteStrings(inner, rewrite)]),
    )
  }
  return value
}

export function renameKeyReferences(
  config: Record<string, JsonValue>,
  previousKey: string,
  nextKey: string,
): Record<string, JsonValue> {
  const escaped = escapeRegExp(previousKey)
  const dotted = new RegExp(`\\bnodes\\.${escaped}(?![a-zA-Z0-9_])`, 'g')
  const bracketed = new RegExp(`\\bnodes\\[(['"])${escaped}\\1\\]`, 'g')
  const rewrite = (text: string) =>
    text
      .replace(dotted, `nodes.${nextKey}`)
      .replace(bracketed, (_match, quote: string) => `nodes[${quote}${nextKey}${quote}]`)
  return rewriteStrings(config, rewrite) as Record<string, JsonValue>
}

export function triggerNodesOf(graph: WorkflowGraph) {
  return graph.nodes.filter((node) => isTriggerType(node.type))
}

export function canonicalGraphJson(graph: WorkflowGraph) {
  const nodes = [...graph.nodes]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((node) => ({
      id: node.id,
      type: node.type,
      key: node.key,
      position: { x: node.position.x, y: node.position.y },
      config: sortKeysDeep(node.config),
      onError: node.onError,
    }))
  const edges = [...graph.edges]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      sourceHandle: edge.sourceHandle,
      target: edge.target,
    }))
  return JSON.stringify({ nodes, edges })
}

function sortKeysDeep(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sortKeysDeep)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, inner]) => [key, sortKeysDeep(inner)]),
    )
  }
  return value
}
