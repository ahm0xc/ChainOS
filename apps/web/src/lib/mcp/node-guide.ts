import { configSchemas, nodeDefinitions } from '@repo/engine/catalog'
import { z } from 'zod'

const outputsByType: Record<string, string> = {
  if: 'true, false',
  loop: 'each (runs once per item), done (runs after the last item)',
  switch: 'one output per case id in config.cases, plus default',
}

const resultsByType: Record<string, string> = {
  manual_trigger: 'The run input JSON.',
  webhook_trigger: '{ method, headers, query, body } of the HTTP request.',
  schedule_trigger:
    '{ scheduledAt, firedAt, cron, timezone }. Runs only while the workflow is published and on. Set timezone to an IANA name such as Europe/Berlin; it defaults to UTC. With frequency cron, cron takes five fields and runs at most once a minute.',
  http_request: '{ status, headers, body }. body is parsed JSON when the response is JSON.',
  code: 'Whatever the code returns.',
  set: 'The object built from fields, or the parsed JSON.',
  if: 'The condition result.',
  switch: 'The matched value.',
  loop: 'Inside the each branch, read loop.item and loop.index. After done, the list of items.',
  wait: 'The number of seconds waited.',
  respond_webhook: 'The response that was sent.',
  run_workflow: 'The output of the called workflow.',
  storage: 'The stored value (get, set, increment) or null (delete).',
}

export const expressionGuide = [
  'Text fields accept templates: {{ expression }}. The expression is JavaScript.',
  'In an expression you can read:',
  '- trigger: what started the run (see the trigger node result).',
  '- nodes.<key>: the result of an earlier node, for example nodes.http_1.body.items.',
  '- secrets.<NAME>: a project secret, for example Bearer {{ secrets.API_KEY }}.',
  '- loop.item and loop.index: the current item inside a Loop each branch.',
  'A field holding only one expression keeps the value type (object, number, list); mixed text becomes a string.',
  'The Code node body is plain JavaScript with the same names available; return the value the node outputs.',
  'Every workflow needs one trigger. Nodes run in connection order; an If, Switch or Loop picks which outputs continue.',
  'onError "continue" lets the run go on when a node fails; its result is then { error }.',
].join('\n')

export function nodeTypeGuide() {
  return nodeDefinitions.map((definition) => ({
    type: definition.type,
    label: definition.label,
    description: definition.description,
    category: definition.category,
    isTrigger: definition.isTrigger,
    keyPrefix: definition.keyPrefix,
    outputs: outputsByType[definition.type] ?? 'out',
    result: resultsByType[definition.type] ?? '',
    fields: definition.fields.map((field) => ({
      name: field.name,
      label: field.label,
      kind: field.kind,
      help: field.help,
      example: field.placeholder,
      onlyWhen: field.showWhen,
      options: field.kind === 'select' ? field.options.map((option) => option.value) : undefined,
    })),
    configSchema: z.toJSONSchema(configSchemas[definition.type], { io: 'input' }),
  }))
}
