import { z } from 'zod'

import { defaultHandle } from './graph.ts'
import type { JsonValue, NodeType } from './graph.ts'

const pairSchema = z.object({ key: z.string(), value: z.string() })

export type Pair = z.infer<typeof pairSchema>

export const httpMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

export const scheduleFrequencies = ['minutes', 'hours', 'days', 'weeks', 'cron'] as const
const minuteSteps = ['1', '2', '5', '10', '15', '20', '30'] as const
const hourSteps = ['1', '2', '3', '4', '6', '8', '12'] as const
const weekdays = [
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
  { value: '0', label: 'Sunday' },
]

export const configSchemas = {
  manual_trigger: z.object({
    input: z.string().default('{}'),
  }),
  webhook_trigger: z.object({
    method: z.enum(['ANY', ...httpMethods]).default('ANY'),
    respond: z.enum(['immediately', 'node']).default('immediately'),
  }),
  schedule_trigger: z.object({
    frequency: z.enum(scheduleFrequencies).default('days'),
    everyMinutes: z.enum(minuteSteps).default('15'),
    everyHours: z.enum(hourSteps).default('1'),
    minute: z.string().default('0'),
    time: z.string().default('09:00'),
    weekday: z.enum(['0', '1', '2', '3', '4', '5', '6']).default('1'),
    cron: z.string().default('0 9 * * 1-5'),
    timezone: z.string().default('UTC'),
  }),
  http_request: z.object({
    method: z.enum(httpMethods).default('GET'),
    url: z.string().default(''),
    headers: z.array(pairSchema).default([]),
    query: z.array(pairSchema).default([]),
    bodyType: z.enum(['none', 'json', 'text', 'form']).default('none'),
    body: z.string().default(''),
    timeoutSeconds: z.coerce.number().min(1).max(120).default(30),
    retries: z.coerce.number().int().min(0).max(3).default(0),
    failOnErrorStatus: z.enum(['yes', 'no']).default('yes'),
  }),
  code: z.object({
    code: z.string().default(''),
  }),
  set: z.object({
    mode: z.enum(['fields', 'json']).default('fields'),
    fields: z.array(pairSchema).default([]),
    json: z.string().default('{}'),
  }),
  if: z.object({
    condition: z.string().default(''),
  }),
  switch: z.object({
    value: z.string().default(''),
    cases: z
      .array(z.object({ id: z.string().min(1), value: z.string() }))
      .max(20)
      .default([]),
  }),
  loop: z.object({
    items: z.string().default(''),
  }),
  wait: z.object({
    seconds: z.string().default('5'),
  }),
  respond_webhook: z.object({
    status: z.string().default('200'),
    headers: z.array(pairSchema).default([]),
    body: z.string().default(''),
  }),
  run_workflow: z.object({
    workflowId: z.string().default(''),
    input: z.string().default(''),
  }),
  storage: z.object({
    operation: z.enum(['get', 'set', 'delete', 'increment']).default('get'),
    key: z.string().default(''),
    value: z.string().default(''),
  }),
} satisfies Record<NodeType, z.ZodType>

export type NodeConfig<T extends NodeType> = z.infer<(typeof configSchemas)[T]>

type FieldBase = {
  name: string
  label: string
  help?: string
  placeholder?: string
  showWhen?: { field: string; equals: string[] }
}

export type FieldSpec =
  | (FieldBase & { kind: 'text' })
  | (FieldBase & { kind: 'textarea'; rows?: number })
  | (FieldBase & { kind: 'code'; language: 'javascript' | 'json' })
  | (FieldBase & {
      kind: 'select'
      options: { value: string; label: string }[]
    })
  | (FieldBase & { kind: 'pairs'; keyPlaceholder: string; valuePlaceholder: string })
  | (FieldBase & { kind: 'cases' })
  | (FieldBase & { kind: 'workflow' })
  | (FieldBase & { kind: 'timezone' })

export type NodeCategory = 'trigger' | 'action' | 'logic' | 'data'

export type OutputHandle = { id: string; label: string | null }

export type NodeDefinition = {
  type: NodeType
  label: string
  description: string
  category: NodeCategory
  isTrigger: boolean
  keyPrefix: string
  fields: FieldSpec[]
}

function options(values: readonly string[]) {
  return values.map((value) => ({ value, label: value }))
}

export const nodeCatalog: Record<NodeType, NodeDefinition> = {
  manual_trigger: {
    type: 'manual_trigger',
    label: 'Manual Trigger',
    description: 'Start the workflow from the Run button.',
    category: 'trigger',
    isTrigger: true,
    keyPrefix: 'manual',
    fields: [
      {
        kind: 'code',
        language: 'json',
        name: 'input',
        label: 'Input',
        help: 'JSON passed to the workflow as trigger when it is run by hand.',
      },
    ],
  },
  webhook_trigger: {
    type: 'webhook_trigger',
    label: 'Webhook Trigger',
    description: 'Start the workflow from an HTTP request.',
    category: 'trigger',
    isTrigger: true,
    keyPrefix: 'webhook',
    fields: [
      {
        kind: 'select',
        name: 'method',
        label: 'Method',
        options: options(['ANY', ...httpMethods]),
      },
      {
        kind: 'select',
        name: 'respond',
        label: 'Reply',
        help: 'Reply at once with the run id, or hold the request for a Respond to Webhook node.',
        options: [
          { value: 'immediately', label: 'Immediately' },
          { value: 'node', label: 'With a Respond to Webhook node' },
        ],
      },
    ],
  },
  schedule_trigger: {
    type: 'schedule_trigger',
    label: 'Schedule Trigger',
    description: 'Start the workflow on a schedule.',
    category: 'trigger',
    isTrigger: true,
    keyPrefix: 'schedule',
    fields: [
      {
        kind: 'select',
        name: 'frequency',
        label: 'Run',
        options: [
          { value: 'minutes', label: 'Every few minutes' },
          { value: 'hours', label: 'Every few hours' },
          { value: 'days', label: 'Every day' },
          { value: 'weeks', label: 'Every week' },
          { value: 'cron', label: 'Custom cron expression' },
        ],
      },
      {
        kind: 'select',
        name: 'everyMinutes',
        label: 'Every',
        options: minuteSteps.map((step) => ({
          value: step,
          label: step === '1' ? '1 minute' : `${step} minutes`,
        })),
        showWhen: { field: 'frequency', equals: ['minutes'] },
      },
      {
        kind: 'select',
        name: 'everyHours',
        label: 'Every',
        options: hourSteps.map((step) => ({
          value: step,
          label: step === '1' ? '1 hour' : `${step} hours`,
        })),
        showWhen: { field: 'frequency', equals: ['hours'] },
      },
      {
        kind: 'text',
        name: 'minute',
        label: 'Minute past the hour',
        placeholder: '0',
        showWhen: { field: 'frequency', equals: ['hours'] },
      },
      {
        kind: 'select',
        name: 'weekday',
        label: 'Day',
        options: weekdays,
        showWhen: { field: 'frequency', equals: ['weeks'] },
      },
      {
        kind: 'text',
        name: 'time',
        label: 'Time',
        placeholder: '09:00',
        help: 'In 24-hour time, for example 17:30.',
        showWhen: { field: 'frequency', equals: ['days', 'weeks'] },
      },
      {
        kind: 'text',
        name: 'cron',
        label: 'Cron expression',
        placeholder: '0 9 * * 1-5',
        help: 'Five fields: minute, hour, day of month, month, day of week.',
        showWhen: { field: 'frequency', equals: ['cron'] },
      },
      { kind: 'timezone', name: 'timezone', label: 'Time zone' },
    ],
  },
  http_request: {
    type: 'http_request',
    label: 'HTTP Request',
    description: 'Call an API or fetch a URL.',
    category: 'action',
    isTrigger: false,
    keyPrefix: 'http',
    fields: [
      {
        kind: 'select',
        name: 'method',
        label: 'Method',
        options: options(httpMethods),
      },
      {
        kind: 'text',
        name: 'url',
        label: 'URL',
        placeholder: 'https://api.example.com/users/{{ trigger.body.id }}',
      },
      {
        kind: 'pairs',
        name: 'headers',
        label: 'Headers',
        keyPlaceholder: 'Authorization',
        valuePlaceholder: 'Bearer {{ secrets.API_KEY }}',
      },
      {
        kind: 'pairs',
        name: 'query',
        label: 'Query',
        keyPlaceholder: 'page',
        valuePlaceholder: '1',
      },
      {
        kind: 'select',
        name: 'bodyType',
        label: 'Body',
        options: [
          { value: 'none', label: 'None' },
          { value: 'json', label: 'JSON' },
          { value: 'text', label: 'Text' },
          { value: 'form', label: 'Form' },
        ],
      },
      {
        kind: 'textarea',
        name: 'body',
        label: 'Body content',
        rows: 6,
        placeholder: '{ "email": "{{ trigger.body.email }}" }',
        help: 'For Form, write one key=value pair per line.',
        showWhen: { field: 'bodyType', equals: ['json', 'text', 'form'] },
      },
      {
        kind: 'text',
        name: 'timeoutSeconds',
        label: 'Timeout in seconds',
      },
      {
        kind: 'select',
        name: 'retries',
        label: 'Retries',
        options: options(['0', '1', '2', '3']),
      },
      {
        kind: 'select',
        name: 'failOnErrorStatus',
        label: 'On a 4xx or 5xx status',
        options: [
          { value: 'yes', label: 'Fail the node' },
          { value: 'no', label: 'Return the response' },
        ],
      },
    ],
  },
  code: {
    type: 'code',
    label: 'Code',
    description: 'Run JavaScript and return a value.',
    category: 'data',
    isTrigger: false,
    keyPrefix: 'code',
    fields: [
      {
        kind: 'code',
        language: 'javascript',
        name: 'code',
        label: 'JavaScript',
        help: 'trigger, nodes, secrets and loop are available. Return the value this node outputs.',
      },
    ],
  },
  set: {
    type: 'set',
    label: 'Set',
    description: 'Build or reshape a JSON value.',
    category: 'data',
    isTrigger: false,
    keyPrefix: 'set',
    fields: [
      {
        kind: 'select',
        name: 'mode',
        label: 'Mode',
        options: [
          { value: 'fields', label: 'Fields' },
          { value: 'json', label: 'JSON' },
        ],
      },
      {
        kind: 'pairs',
        name: 'fields',
        label: 'Fields',
        keyPlaceholder: 'email',
        valuePlaceholder: '{{ trigger.body.email }}',
        showWhen: { field: 'mode', equals: ['fields'] },
      },
      {
        kind: 'code',
        language: 'json',
        name: 'json',
        label: 'JSON',
        showWhen: { field: 'mode', equals: ['json'] },
      },
    ],
  },
  if: {
    type: 'if',
    label: 'If',
    description: 'Take one of two branches.',
    category: 'logic',
    isTrigger: false,
    keyPrefix: 'if',
    fields: [
      {
        kind: 'text',
        name: 'condition',
        label: 'Condition',
        placeholder: '{{ nodes.http_1.status === 200 }}',
      },
    ],
  },
  switch: {
    type: 'switch',
    label: 'Switch',
    description: 'Route by matching a value against cases.',
    category: 'logic',
    isTrigger: false,
    keyPrefix: 'switch',
    fields: [
      {
        kind: 'text',
        name: 'value',
        label: 'Value',
        placeholder: '{{ trigger.body.type }}',
      },
      { kind: 'cases', name: 'cases', label: 'Cases' },
    ],
  },
  loop: {
    type: 'loop',
    label: 'Loop',
    description: 'Run the nodes after Each once per item.',
    category: 'logic',
    isTrigger: false,
    keyPrefix: 'loop',
    fields: [
      {
        kind: 'text',
        name: 'items',
        label: 'Items',
        placeholder: '{{ nodes.http_1.body.items }}',
        help: 'Inside the loop, read loop.item and loop.index.',
      },
    ],
  },
  wait: {
    type: 'wait',
    label: 'Wait',
    description: 'Pause for up to five minutes.',
    category: 'logic',
    isTrigger: false,
    keyPrefix: 'wait',
    fields: [{ kind: 'text', name: 'seconds', label: 'Seconds' }],
  },
  respond_webhook: {
    type: 'respond_webhook',
    label: 'Respond to Webhook',
    description: 'Send the reply for a held webhook request.',
    category: 'action',
    isTrigger: false,
    keyPrefix: 'respond',
    fields: [
      { kind: 'text', name: 'status', label: 'Status code' },
      {
        kind: 'pairs',
        name: 'headers',
        label: 'Headers',
        keyPlaceholder: 'Content-Type',
        valuePlaceholder: 'application/json',
      },
      {
        kind: 'textarea',
        name: 'body',
        label: 'Body',
        rows: 6,
        placeholder: '{{ nodes.set_1 }}',
      },
    ],
  },
  run_workflow: {
    type: 'run_workflow',
    label: 'Run Workflow',
    description: 'Call another workflow in this project.',
    category: 'action',
    isTrigger: false,
    keyPrefix: 'workflow',
    fields: [
      { kind: 'workflow', name: 'workflowId', label: 'Workflow' },
      {
        kind: 'textarea',
        name: 'input',
        label: 'Input',
        rows: 4,
        placeholder: '{{ nodes.set_1 }}',
        help: 'Passed to the other workflow as its trigger.',
      },
    ],
  },
  storage: {
    type: 'storage',
    label: 'Storage',
    description: 'Keep a value between runs.',
    category: 'data',
    isTrigger: false,
    keyPrefix: 'storage',
    fields: [
      {
        kind: 'select',
        name: 'operation',
        label: 'Operation',
        options: [
          { value: 'get', label: 'Get' },
          { value: 'set', label: 'Set' },
          { value: 'delete', label: 'Delete' },
          { value: 'increment', label: 'Increment' },
        ],
      },
      { kind: 'text', name: 'key', label: 'Key', placeholder: 'last_seen_id' },
      {
        kind: 'text',
        name: 'value',
        label: 'Value',
        placeholder: '{{ nodes.http_1.body.id }}',
        help: 'For Increment, the amount to add. Defaults to 1.',
        showWhen: { field: 'operation', equals: ['set', 'increment'] },
      },
    ],
  },
}

export const nodeDefinitions = Object.values(nodeCatalog)

export function defaultConfigOf(type: NodeType): Record<string, JsonValue> {
  return configSchemas[type].parse({})
}

export function outputHandlesOf(
  type: NodeType,
  config: Record<string, JsonValue>,
): OutputHandle[] {
  if (type === 'if') {
    return [
      { id: 'true', label: 'True' },
      { id: 'false', label: 'False' },
    ]
  }
  if (type === 'loop') {
    return [
      { id: 'each', label: 'Each' },
      { id: 'done', label: 'Done' },
    ]
  }
  if (type === 'switch') {
    const parsed = configSchemas.switch.safeParse(config)
    const cases = parsed.success ? parsed.data.cases : []
    return [
      ...cases.map((item) => ({ id: item.id, label: item.value || 'Case' })),
      { id: 'default', label: 'Default' },
    ]
  }
  return [{ id: defaultHandle, label: null }]
}
