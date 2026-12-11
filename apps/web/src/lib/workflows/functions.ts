import { workflowGraphSchema } from '@repo/engine/graph'
import { validateGraph } from '@repo/engine/validate'
import { createServerFn } from '@tanstack/react-start'
import { and, desc, eq, isNull, max, ne, sql } from 'drizzle-orm'
import { z } from 'zod'

import { ownedProject, ownedProjectBySlug, ownedWorkflow } from '~/lib/access'
import { requireUser } from '~/lib/auth/session'
import { db } from '~/lib/db'
import { project, secret, workflow, workflowSnapshot } from '~/lib/db/schema'
import type { RunStatus } from '~/lib/db/schema'
import { uuidv7 } from '~/lib/id'
import { graphHash, upsertSnapshot } from '~/lib/runner/snapshots'

import { ensureTriggers, listTriggers, pruneTriggers } from './triggers'

const nameSchema = z.string().trim().min(1).max(80)

export const listWorkflows = createServerFn({ method: 'GET' })
  .validator(z.object({ projectSlug: z.string().optional() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const scope = data.projectSlug
      ? await ownedProjectBySlug(user.id, data.projectSlug)
      : null
    const rows = await db
      .select({
        id: workflow.id,
        name: workflow.name,
        isActive: workflow.isActive,
        isPublished: sql<number>`${workflow.publishedSnapshotId} is not null`,
        updatedAt: workflow.updatedAt,
        projectSlug: project.slug,
        projectName: project.name,
        lastRunStatus: sql<RunStatus | null>`(select r.status from run r where r.workflow_id = ${workflow.id} order by r.id desc limit 1)`,
        lastRunAt: sql<number | null>`(select r.created_at from run r where r.workflow_id = ${workflow.id} order by r.id desc limit 1)`,
      })
      .from(workflow)
      .innerJoin(project, eq(project.id, workflow.projectId))
      .where(
        and(
          eq(project.ownerId, user.id),
          isNull(project.deletedAt),
          isNull(workflow.deletedAt),
          scope ? eq(project.id, scope.id) : undefined,
        ),
      )
      .orderBy(desc(workflow.updatedAt))
    return rows.map((row) => ({
      ...row,
      isPublished: Boolean(row.isPublished),
      updatedAt: row.updatedAt.getTime(),
    }))
  })

export const createWorkflow = createServerFn({ method: 'POST' })
  .validator(z.object({ projectId: z.string(), name: nameSchema.optional() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const owner = await ownedProject(user.id, data.projectId)
    const id = uuidv7()
    await db.insert(workflow).values({
      id,
      projectId: owner.id,
      name: data.name ?? 'Untitled workflow',
      draftGraph: { nodes: [], edges: [] },
    })
    return { id, projectSlug: owner.slug }
  })

export const getWorkflow = createServerFn({ method: 'GET' })
  .validator(z.object({ workflowId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)
    const [published] = found.workflow.publishedSnapshotId
      ? await db
          .select({
            snapshotId: workflowSnapshot.id,
            version: workflowSnapshot.version,
            hash: workflowSnapshot.hash,
          })
          .from(workflowSnapshot)
          .where(eq(workflowSnapshot.id, found.workflow.publishedSnapshotId))
      : []
    const secrets = await db
      .select({ name: secret.name })
      .from(secret)
      .where(eq(secret.projectId, found.project.id))
      .orderBy(secret.name)
    const siblings = await db
      .select({ id: workflow.id, name: workflow.name })
      .from(workflow)
      .where(
        and(
          eq(workflow.projectId, found.project.id),
          isNull(workflow.deletedAt),
          ne(workflow.id, found.workflow.id),
        ),
      )
      .orderBy(workflow.name)
    return {
      id: found.workflow.id,
      name: found.workflow.name,
      isActive: found.workflow.isActive,
      draftGraph: found.workflow.draftGraph,
      draftRevision: found.workflow.draftRevision,
      draftHash: graphHash(found.workflow.draftGraph),
      published: published ?? null,
      project: {
        id: found.project.id,
        slug: found.project.slug,
        name: found.project.name,
      },
      triggers: await ensureTriggers(found.workflow.id, found.workflow.draftGraph),
      secretNames: secrets.map((row) => row.name),
      workflows: siblings,
    }
  })

export const saveDraft = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      workflowId: z.string(),
      revision: z.number().int(),
      graph: workflowGraphSchema,
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)
    const saved = await db
      .update(workflow)
      .set({ draftGraph: data.graph, draftRevision: data.revision + 1 })
      .where(
        and(
          eq(workflow.id, found.workflow.id),
          eq(workflow.draftRevision, data.revision),
        ),
      )
      .returning({ revision: workflow.draftRevision })
    if (saved.length === 0) {
      throw new Error('This workflow was changed somewhere else. Reload to get the latest copy.')
    }
    return {
      revision: data.revision + 1,
      draftHash: graphHash(data.graph),
      triggers: await ensureTriggers(found.workflow.id, data.graph),
    }
  })

export const renameWorkflow = createServerFn({ method: 'POST' })
  .validator(z.object({ workflowId: z.string(), name: nameSchema }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)
    await db
      .update(workflow)
      .set({ name: data.name })
      .where(eq(workflow.id, found.workflow.id))
    return { name: data.name }
  })

export const publishWorkflow = createServerFn({ method: 'POST' })
  .validator(z.object({ workflowId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)
    const graph = found.workflow.draftGraph
    const [issue] = validateGraph(graph)
    if (issue) throw new Error(issue.message)

    const snapshot = await upsertSnapshot(found.workflow.id, graph)
    let version = snapshot.version
    if (version === null) {
      const [latest] = await db
        .select({ value: max(workflowSnapshot.version) })
        .from(workflowSnapshot)
        .where(eq(workflowSnapshot.workflowId, found.workflow.id))
      version = (latest?.value ?? 0) + 1
      await db
        .update(workflowSnapshot)
        .set({ version })
        .where(eq(workflowSnapshot.id, snapshot.id))
    }
    await db
      .update(workflow)
      .set({ publishedSnapshotId: snapshot.id })
      .where(eq(workflow.id, found.workflow.id))
    await pruneTriggers(found.workflow.id, graph)
    return {
      snapshotId: snapshot.id,
      version,
      hash: snapshot.hash,
      triggers: await listTriggers(found.workflow.id),
    }
  })

export const setWorkflowActive = createServerFn({ method: 'POST' })
  .validator(z.object({ workflowId: z.string(), isActive: z.boolean() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)
    if (data.isActive && !found.workflow.publishedSnapshotId) {
      throw new Error('Publish the workflow before turning it on.')
    }
    await db
      .update(workflow)
      .set({ isActive: data.isActive })
      .where(eq(workflow.id, found.workflow.id))
    return { isActive: data.isActive }
  })

export const trashWorkflow = createServerFn({ method: 'POST' })
  .validator(z.object({ workflowId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)
    await db
      .update(workflow)
      .set({ deletedAt: new Date(), isActive: false })
      .where(eq(workflow.id, found.workflow.id))
  })
