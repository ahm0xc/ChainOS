import { configSchemas } from './catalog.ts'
import { resolveTemplate } from './expressions.ts'
import { defaultHandle, isTriggerType } from './graph.ts'
import type { GraphEdge, GraphNode, JsonValue } from './graph.ts'
import { createRedactor } from './redact.ts'
import { runners } from './runners.ts'
import type { RunnerResult } from './runners.ts'
import { createSandbox } from './sandbox.ts'
import type { Sandbox } from './sandbox.ts'
import type { ExecuteOptions, ExecuteResult, StepRecord } from './types.ts'
import { hasCycle } from './validate.ts'

const canceled = Symbol('canceled')

type NodeFailure = Error & { nodeId: string; isNodeFailure: true }

function nodeFailure(message: string, nodeId: string): NodeFailure {
  return Object.assign(new Error(message), { nodeId, isNodeFailure: true as const })
}

function isNodeFailure(error: unknown): error is NodeFailure {
  return error instanceof Error && 'isNodeFailure' in error
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function failed(message: string, nodeId: string | null, output: JsonValue = null): ExecuteResult {
  return { status: 'error', output, error: { message, nodeId } }
}

export async function executeWorkflow(options: ExecuteOptions): Promise<ExecuteResult> {
  const { graph, limits, host, signal } = options

  if (hasCycle(graph)) {
    return failed('The workflow has a cycle. Use a Loop node to repeat steps.', null)
  }
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))
  const trigger = nodeById.get(options.triggerNodeId)
  if (!trigger || !isTriggerType(trigger.type)) {
    return failed('The trigger this run started from is no longer in the workflow.', null)
  }

  const outgoing = new Map<string, GraphEdge[]>()
  const incoming = new Map<string, GraphEdge[]>()
  for (const edge of graph.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge])
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge])
  }

  function reach(start: string[]) {
    const seen = new Set<string>()
    const stack = [...start]
    while (stack.length > 0) {
      const id = stack.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      for (const edge of outgoing.get(id) ?? []) stack.push(edge.target)
    }
    return seen
  }

  function eachTargets(loopId: string) {
    return (outgoing.get(loopId) ?? [])
      .filter((edge) => edge.sourceHandle === 'each')
      .map((edge) => edge.target)
  }

  const bodies = new Map<string, Set<string>>()

  function bodyOf(loopId: string) {
    let body = bodies.get(loopId)
    if (!body) {
      body = reach(eachTargets(loopId))
      bodies.set(loopId, body)
    }
    return body
  }

  function ownNodes(members: Set<string>) {
    const own = new Set(members)
    for (const id of members) {
      if (nodeById.get(id)?.type !== 'loop') continue
      for (const inner of bodyOf(id)) own.delete(inner)
    }
    return own
  }

  function ordered(own: Set<string>) {
    const waiting = new Map<string, number>()
    for (const id of own) {
      waiting.set(id, (incoming.get(id) ?? []).filter((edge) => own.has(edge.source)).length)
    }
    const order: GraphNode[] = []
    const ready = [...own].filter((id) => waiting.get(id) === 0).map((id) => nodeById.get(id)!)
    while (ready.length > 0) {
      ready.sort(
        (a, b) =>
          a.position.x - b.position.x || a.position.y - b.position.y || a.id.localeCompare(b.id),
      )
      const node = ready.shift()!
      order.push(node)
      for (const edge of outgoing.get(node.id) ?? []) {
        if (!own.has(edge.target)) continue
        const left = (waiting.get(edge.target) ?? 0) - 1
        waiting.set(edge.target, left)
        if (left === 0) ready.push(nodeById.get(edge.target)!)
      }
    }
    return order
  }

  const scope: { nodes: Record<string, JsonValue>; loop: JsonValue } = { nodes: {}, loop: null }
  const redactor = createRedactor(options.secrets)
  let sandbox: Sandbox | null = null
  let lastOutput: JsonValue = null
  let seq = 0
  let recorded = 0

  async function sandboxOf() {
    if (!sandbox) {
      sandbox = await createSandbox({
        memoryBytes: limits.sandboxMemoryBytes,
        timeoutMs: limits.codeTimeoutMs,
      })
      sandbox.setGlobal('trigger', options.triggerPayload)
      sandbox.setGlobal('secrets', options.secrets)
      sandbox.setGlobal('nodes', scope.nodes)
      sandbox.setGlobal('loop', scope.loop)
    }
    return sandbox
  }

  async function evaluate(expression: string) {
    const active = await sandboxOf()
    try {
      return active.evaluate(expression)
    } catch (error) {
      throw new Error(`{{ ${expression} }} failed: ${messageOf(error)}`)
    }
  }

  async function runCode(code: string) {
    return (await sandboxOf()).runCode(code)
  }

  function setNodeOutput(key: string, value: JsonValue) {
    scope.nodes[key] = value
    sandbox?.setNodeOutput(key, value)
    lastOutput = value
  }

  function setLoop(value: JsonValue) {
    scope.loop = value
    sandbox?.setGlobal('loop', value)
  }

  async function emit(step: StepRecord) {
    if (step.status !== 'error' && recorded >= limits.maxRecordedSteps) return
    recorded++
    await options.onStep({
      ...step,
      input: redactor.json(step.input),
      output: redactor.json(step.output),
      error: step.error === null ? null : redactor.text(step.error),
    })
  }

  async function runLoop(node: GraphNode, setInput: (input: JsonValue) => void): Promise<RunnerResult> {
    const config = configSchemas.loop.parse(node.config)
    const items = await resolveTemplate(config.items, evaluate)
    setInput({ items })
    if (!Array.isArray(items)) {
      throw new Error('Items must be a list, for example {{ nodes.http_1.body.items }}.')
    }
    if (items.length > limits.maxLoopIterations) {
      throw new Error(
        `The list has ${items.length} items. A loop can run at most ${limits.maxLoopIterations} times.`,
      )
    }
    const body = bodyOf(node.id)
    const entries = new Set(eachTargets(node.id))
    const previous = scope.loop
    const results: JsonValue[] = []
    try {
      for (const [index, item] of items.entries()) {
        if (signal?.aborted) throw canceled
        setLoop({ item, index })
        results.push(body.size > 0 ? await runRegion(body, entries) : item)
      }
    } finally {
      setLoop(previous)
    }
    return { output: results, handles: ['done'] }
  }

  async function runNode(node: GraphNode) {
    if (signal?.aborted) throw canceled
    options.onNodeStart?.(node.id)
    const startedAt = Date.now()
    const stepSeq = seq++
    let input: JsonValue = null
    const setInput = (value: JsonValue) => {
      input = value
    }
    try {
      const result =
        node.type === 'loop'
          ? await runLoop(node, setInput)
          : await runners[node.type]({
              node,
              triggerPayload: options.triggerPayload,
              evaluate,
              runCode,
              host,
              limits,
              signal,
              setInput,
            })
      setNodeOutput(node.key, result.output)
      await emit({
        nodeId: node.id,
        seq: stepSeq,
        status: 'success',
        input,
        output: result.output,
        error: null,
        startedAt,
        finishedAt: Date.now(),
      })
      return result.handles
    } catch (error) {
      if (error === canceled || signal?.aborted) throw canceled
      if (isNodeFailure(error)) throw error
      const message = redactor.text(messageOf(error))
      const output: JsonValue = node.onError === 'continue' ? { error: message } : null
      await emit({
        nodeId: node.id,
        seq: stepSeq,
        status: 'error',
        input,
        output,
        error: message,
        startedAt,
        finishedAt: Date.now(),
      })
      if (node.onError !== 'continue') throw nodeFailure(message, node.id)
      setNodeOutput(node.key, output)
      return [defaultHandle]
    }
  }

  async function runRegion(members: Set<string>, entries: Set<string>): Promise<JsonValue> {
    const own = ownNodes(members)
    const active = new Set<string>()
    let regionOutput: JsonValue = null
    for (const node of ordered(own)) {
      const shouldRun =
        entries.has(node.id) ||
        (incoming.get(node.id) ?? []).some((edge) => own.has(edge.source) && active.has(edge.id))
      if (!shouldRun) continue
      const handles = await runNode(node)
      regionOutput = scope.nodes[node.key] ?? null
      for (const edge of outgoing.get(node.id) ?? []) {
        if (handles.includes(edge.sourceHandle)) active.add(edge.id)
      }
    }
    return regionOutput
  }

  try {
    await runRegion(reach([trigger.id]), new Set([trigger.id]))
    return { status: 'success', output: lastOutput, error: null }
  } catch (error) {
    if (error === canceled) return { status: 'canceled', output: lastOutput, error: null }
    if (isNodeFailure(error)) return failed(error.message, error.nodeId, lastOutput)
    return failed(redactor.text(messageOf(error)), null, lastOutput)
  } finally {
    ;(sandbox as Sandbox | null)?.dispose()
  }
}
