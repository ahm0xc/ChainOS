import { configSchemas } from './catalog.ts'
import type { Pair } from './catalog.ts'
import { parseTemplate, resolveDeep, resolveTemplate, textOf } from './expressions.ts'
import type { Evaluate } from './expressions.ts'
import { defaultHandle } from './graph.ts'
import type { GraphNode, JsonValue } from './graph.ts'
import { sendHttpRequest, sleep } from './http.ts'
import type { EngineHost, EngineLimits } from './types.ts'

export type RunnerContext = {
  node: GraphNode
  triggerPayload: JsonValue
  evaluate: Evaluate
  runCode: (code: string) => Promise<JsonValue>
  host: EngineHost
  limits: EngineLimits
  signal?: AbortSignal
  setInput: (input: JsonValue) => void
}

export type RunnerResult = { output: JsonValue; handles: string[] }

type Runner = (context: RunnerContext) => Promise<RunnerResult>

function done(output: JsonValue, handle: string = defaultHandle): RunnerResult {
  return { output, handles: [handle] }
}

async function resolveText(source: string, evaluate: Evaluate) {
  return textOf(await resolveTemplate(source, evaluate))
}

async function resolvePairs(pairs: Pair[], evaluate: Evaluate) {
  const resolved: Record<string, string> = {}
  for (const pair of pairs) {
    const key = (await resolveText(pair.key, evaluate)).trim()
    if (!key) continue
    resolved[key] = await resolveText(pair.value, evaluate)
  }
  return resolved
}

async function resolveJsonText(source: string, evaluate: Evaluate): Promise<JsonValue> {
  const text = source.trim()
  if (!text) return {}
  let parsed: JsonValue | undefined
  try {
    parsed = JSON.parse(text) as JsonValue
  } catch {
    parsed = undefined
  }
  if (parsed !== undefined) {
    return resolveDeep(parsed, evaluate)
  }
  const parts = parseTemplate(text)
  const [only] = parts
  if (parts.length === 1 && only?.kind === 'expression') return evaluate(only.value)
  const encoded = await resolveTemplate(text, evaluate, (value) => JSON.stringify(value))
  try {
    return JSON.parse(textOf(encoded)) as JsonValue
  } catch {
    throw new Error('The JSON is not valid. Check for a missing quote, comma or bracket.')
  }
}

function truthy(value: JsonValue) {
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase()
    return text !== '' && text !== 'false' && text !== '0' && text !== 'null' && text !== 'undefined'
  }
  return Boolean(value)
}

function matches(left: JsonValue, right: JsonValue) {
  const primitive = (value: JsonValue) => value === null || typeof value !== 'object'
  if (primitive(left) && primitive(right)) return String(left) === String(right)
  return JSON.stringify(left) === JSON.stringify(right)
}

const trigger: Runner = async ({ triggerPayload, setInput }) => {
  setInput(null)
  return done(triggerPayload)
}

const httpRequest: Runner = async ({ node, evaluate, limits, signal, setInput }) => {
  const config = configSchemas.http_request.parse(node.config)
  const url = (await resolveText(config.url, evaluate)).trim()
  const headers = await resolvePairs(config.headers, evaluate)
  const query = await resolvePairs(config.query, evaluate)
  let body: string | null = null
  if (config.bodyType !== 'none' && config.method !== 'GET') {
    const resolved = await resolveText(config.body, evaluate)
    const hasContentType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')
    if (config.bodyType === 'form') {
      const form = new URLSearchParams()
      for (const line of resolved.split('\n')) {
        const separator = line.indexOf('=')
        if (separator > 0) form.append(line.slice(0, separator).trim(), line.slice(separator + 1).trim())
      }
      body = form.toString()
      if (!hasContentType) headers['Content-Type'] = 'application/x-www-form-urlencoded'
    } else {
      body = resolved
      if (!hasContentType) {
        headers['Content-Type'] = config.bodyType === 'json' ? 'application/json' : 'text/plain'
      }
    }
  }
  setInput({ method: config.method, url, headers, query, body })
  if (!url) throw new Error('Enter a URL for the request.')
  let target: URL
  try {
    target = new URL(url)
  } catch {
    throw new Error(`${url} is not a valid URL. Include https:// at the start.`)
  }
  for (const [key, value] of Object.entries(query)) target.searchParams.append(key, value)
  const response = await sendHttpRequest({
    method: config.method,
    url: target.toString(),
    headers,
    body,
    timeoutMs: config.timeoutSeconds * 1000,
    retries: config.retries,
    failOnErrorStatus: config.failOnErrorStatus === 'yes',
    maxResponseBytes: limits.maxHttpResponseBytes,
    allowPrivateNetwork: limits.allowPrivateNetwork,
    signal,
  })
  return done(response)
}

const code: Runner = async ({ node, runCode, setInput }) => {
  const config = configSchemas.code.parse(node.config)
  setInput({ code: config.code })
  return done(await runCode(config.code))
}

const set: Runner = async ({ node, evaluate, setInput }) => {
  const config = configSchemas.set.parse(node.config)
  if (config.mode === 'json') {
    const value = await resolveJsonText(config.json, evaluate)
    setInput({ mode: 'json', json: value })
    return done(value)
  }
  const value: Record<string, JsonValue> = {}
  for (const field of config.fields) {
    const key = (await resolveText(field.key, evaluate)).trim()
    if (!key) continue
    value[key] = await resolveTemplate(field.value, evaluate)
  }
  setInput({ mode: 'fields', fields: value })
  return done(value)
}

const ifNode: Runner = async ({ node, evaluate, setInput }) => {
  const config = configSchemas.if.parse(node.config)
  const value = await resolveTemplate(config.condition, evaluate)
  setInput({ condition: value })
  const result = truthy(value)
  return done({ result }, result ? 'true' : 'false')
}

const switchNode: Runner = async ({ node, evaluate, setInput }) => {
  const config = configSchemas.switch.parse(node.config)
  const value = await resolveTemplate(config.value, evaluate)
  const cases: { id: string; value: JsonValue }[] = []
  for (const item of config.cases) {
    cases.push({ id: item.id, value: await resolveTemplate(item.value, evaluate) })
  }
  setInput({ value, cases: cases.map((item) => item.value) })
  const matched = cases.find((item) => matches(item.value, value))?.id ?? 'default'
  return done({ value, matched }, matched)
}

const wait: Runner = async ({ node, evaluate, limits, signal, setInput }) => {
  const config = configSchemas.wait.parse(node.config)
  const seconds = Number(await resolveText(config.seconds, evaluate))
  setInput({ seconds: Number.isFinite(seconds) ? seconds : null })
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Seconds must be a number of zero or more.')
  if (seconds * 1000 > limits.maxWaitMs) {
    throw new Error(`Wait can pause for at most ${Math.round(limits.maxWaitMs / 1000)} seconds.`)
  }
  await sleep(seconds * 1000, signal)
  return done({ waitedSeconds: seconds })
}

const respondWebhook: Runner = async ({ node, evaluate, host, setInput }) => {
  const config = configSchemas.respond_webhook.parse(node.config)
  const status = Number(await resolveText(config.status, evaluate))
  const headers = await resolvePairs(config.headers, evaluate)
  const body = await resolveTemplate(config.body, evaluate)
  setInput({ status: Number.isFinite(status) ? status : null, headers, body })
  if (!Number.isInteger(status) || status < 200 || status > 599) {
    throw new Error('Status code must be a number from 200 to 599.')
  }
  host.respond({ status, headers, body })
  return done({ status })
}

const runWorkflow: Runner = async ({ node, evaluate, host, setInput }) => {
  const config = configSchemas.run_workflow.parse(node.config)
  const input = config.input.trim() ? await resolveTemplate(config.input, evaluate) : {}
  setInput({ workflowId: config.workflowId, input })
  if (!config.workflowId) throw new Error('Choose a workflow to run.')
  return done(await host.runWorkflow(config.workflowId, input))
}

const storage: Runner = async ({ node, evaluate, host, setInput }) => {
  const config = configSchemas.storage.parse(node.config)
  const key = (await resolveText(config.key, evaluate)).trim()
  const value = await resolveTemplate(config.value, evaluate)
  setInput({ operation: config.operation, key, value: config.operation === 'get' || config.operation === 'delete' ? null : value })
  if (!key) throw new Error('Enter a key.')
  if (key.length > 200) throw new Error('A key can be at most 200 characters.')
  if (config.operation === 'get') return done(await host.storage.get(key))
  if (config.operation === 'set') {
    await host.storage.set(key, value)
    return done(value)
  }
  if (config.operation === 'delete') {
    await host.storage.delete(key)
    return done(null)
  }
  const amount = value === '' || value === null ? 1 : Number(value)
  if (!Number.isFinite(amount)) throw new Error('The amount to add must be a number.')
  return done(await host.storage.increment(key, amount))
}

export const runners: Record<Exclude<GraphNode['type'], 'loop'>, Runner> = {
  manual_trigger: trigger,
  webhook_trigger: trigger,
  schedule_trigger: trigger,
  http_request: httpRequest,
  code,
  set,
  if: ifNode,
  switch: switchNode,
  wait,
  respond_webhook: respondWebhook,
  run_workflow: runWorkflow,
  storage,
}
