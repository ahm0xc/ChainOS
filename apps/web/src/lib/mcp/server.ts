import { McpServer } from '@modelcontextprotocol/server'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { activityLogEnabled } from './context'
import type { McpContext } from './context'
import { registerTools } from './define-tool'
import { expressionGuide, nodeTypeGuide } from './node-guide'
import { isMcpScope } from './scopes'
import { accountTools } from './tools/account'
import { dataTools } from './tools/data'
import { projectTools } from './tools/projects'
import { runTools } from './tools/runs'
import { workflowTools } from './tools/workflows'

const instructions = [
  'Chainos runs automation workflows. A workflow is a graph of nodes started by a trigger (manual, webhook or schedule).',
  'Projects hold workflows, secrets and stored values. Most tools take a project id or slug from list_projects.',
  'To build a workflow: read list_node_types, then create_workflow or edit_workflow, then run_workflow in draft mode to test it, then publish_workflow and set_workflow_active.',
  'Changes are saved as a draft; nothing goes live until it is published and turned on. That includes schedules: a Schedule Trigger fires only on the published version of an active workflow.',
].join('\n')

export async function buildServer(authInfo: AuthInfo | undefined) {
  const userId = typeof authInfo?.extra?.userId === 'string' ? authInfo.extra.userId : null
  if (!authInfo || !userId) throw new Error('The MCP request has no signed-in user.')

  const context: McpContext = {
    userId,
    clientId: authInfo.clientId,
    scopes: new Set(authInfo.scopes.filter(isMcpScope)),
    logActivity: await activityLogEnabled(userId),
  }

  const server = new McpServer({ name: 'chainos', version: '1.0.0' }, { instructions })

  registerTools(server, context, [
    ...projectTools,
    ...workflowTools,
    ...runTools,
    ...dataTools,
    ...accountTools,
  ])

  server.registerResource(
    'node-types',
    'chainos://node-types',
    {
      title: 'Workflow node types',
      description: 'Every node type, its fields and config schema, and how expressions work.',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({ expressions: expressionGuide, nodeTypes: nodeTypeGuide() }, null, 2),
        },
      ],
    }),
  )

  server.registerPrompt(
    'build_workflow',
    {
      title: 'Build a workflow',
      description: 'Walk through building, testing and publishing a Chainos workflow.',
      argsSchema: z.object({
        goal: z.string().describe('What the workflow should do.'),
        project: z.string().optional().describe('Project id or slug to build it in.'),
      }),
    },
    ({ goal, project }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Build a Chainos workflow that does this: ${goal}`,
              project ? `Put it in the project ${project}.` : 'Ask me which project to use if it is not obvious from list_projects.',
              'Steps:',
              '1. Call list_node_types to learn the nodes and the {{ expression }} syntax.',
              '2. Check list_secrets for credentials; ask me for any that are missing and save them with set_secret. Never put a credential in a node config.',
              '3. Create the workflow with create_workflow, passing the nodes as operations.',
              '4. Test it with run_workflow in draft mode and read each step. Fix problems with edit_workflow and run again.',
              '5. When it works, tell me what it does and ask before calling publish_workflow and set_workflow_active.',
            ].join('\n'),
          },
        },
      ],
    }),
  )

  return server
}
