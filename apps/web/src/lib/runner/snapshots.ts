import { canonicalGraphJson } from '@repo/engine/graph'
import type { WorkflowGraph } from '@repo/engine/graph'
import { and, eq } from 'drizzle-orm'

import { sha256 } from '~/lib/crypto'
import { db } from '~/lib/db'
import { workflowSnapshot } from '~/lib/db/schema'
import { uuidv7 } from '~/lib/id'

export function graphHash(graph: WorkflowGraph) {
  return sha256(canonicalGraphJson(graph))
}

export async function upsertSnapshot(workflowId: string, graph: WorkflowGraph) {
  const hash = graphHash(graph)
  await db
    .insert(workflowSnapshot)
    .values({ id: uuidv7(), workflowId, hash, graph })
    .onConflictDoNothing()
  const [snapshot] = await db
    .select({
      id: workflowSnapshot.id,
      hash: workflowSnapshot.hash,
      version: workflowSnapshot.version,
    })
    .from(workflowSnapshot)
    .where(
      and(
        eq(workflowSnapshot.workflowId, workflowId),
        eq(workflowSnapshot.hash, hash),
      ),
    )
  if (!snapshot) throw new Error('Could not save a copy of the workflow.')
  return snapshot
}
