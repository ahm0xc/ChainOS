import type { WorkflowGraph } from '@repo/engine/graph'
import { and, eq, notInArray } from 'drizzle-orm'

import { db } from '~/lib/db'
import { workflowTrigger } from '~/lib/db/schema'
import { randomToken, uuidv7 } from '~/lib/id'

function webhookNodeIds(graph: WorkflowGraph) {
  return graph.nodes
    .filter((node) => node.type === 'webhook_trigger')
    .map((node) => node.id)
}

export async function listTriggers(workflowId: string) {
  return db
    .select({ nodeId: workflowTrigger.nodeId, token: workflowTrigger.token })
    .from(workflowTrigger)
    .where(eq(workflowTrigger.workflowId, workflowId))
}

export async function ensureTriggers(workflowId: string, graph: WorkflowGraph) {
  const nodeIds = webhookNodeIds(graph)
  if (nodeIds.length > 0) {
    await db
      .insert(workflowTrigger)
      .values(
        nodeIds.map((nodeId) => ({
          id: uuidv7(),
          workflowId,
          nodeId,
          type: 'webhook' as const,
          token: randomToken(),
        })),
      )
      .onConflictDoNothing()
  }
  return listTriggers(workflowId)
}

export async function pruneTriggers(workflowId: string, graph: WorkflowGraph) {
  const nodeIds = webhookNodeIds(graph)
  await db
    .delete(workflowTrigger)
    .where(
      nodeIds.length > 0
        ? and(
            eq(workflowTrigger.workflowId, workflowId),
            notInArray(workflowTrigger.nodeId, nodeIds),
          )
        : eq(workflowTrigger.workflowId, workflowId),
    )
}
