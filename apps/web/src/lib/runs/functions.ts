import { jsonSchema, isTriggerType } from '@repo/engine/graph'
import type { JsonValue } from '@repo/engine/graph'
import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { and, desc, eq, isNull, lt } from 'drizzle-orm'
import { z } from 'zod'

import { ownedProjectBySlug, ownedWorkflow } from '~/lib/access'
import { requireUser } from '~/lib/auth/session'
import { db } from '~/lib/db'
import {
  project,
  run,
  runStatuses,
  runStep,
  workflow,
  workflowSnapshot,
  workflowTrigger,
} from '~/lib/db/schema'
import { cancelRun, enqueueRun, waitForTestWebhook } from '~/lib/runner/queue'
import { upsertSnapshot } from '~/lib/runner/snapshots'

import { toRunView, toStepView } from './views'

const pageSize = 50

export const listRuns = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      projectSlug: z.string().optional(),
      workflowId: z.string().optional(),
      status: z.enum(runStatuses).optional(),
      cursor: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const scope = data.projectSlug
      ? await ownedProjectBySlug(user.id, data.projectSlug)
      : null
    const rows = await db
      .select({
        run,
        workflowName: workflow.name,
        projectSlug: project.slug,
        projectName: project.name,
      })
      .from(run)
      .innerJoin(workflow, eq(workflow.id, run.workflowId))
      .innerJoin(project, eq(project.id, run.projectId))
      .where(
        and(
          eq(project.ownerId, user.id),
          isNull(project.deletedAt),
          isNull(workflow.deletedAt),
          scope ? eq(run.projectId, scope.id) : undefined,
          data.workflowId ? eq(run.workflowId, data.workflowId) : undefined,
          data.status ? eq(run.status, data.status) : undefined,
          data.cursor ? lt(run.id, data.cursor) : undefined,
        ),
      )
      .orderBy(desc(run.id))
      .limit(pageSize + 1)
    const page = rows.slice(0, pageSize)
    return {
      runs: page.map((row) => ({
        ...toRunView(row.run),
        workflowName: row.workflowName,
        projectSlug: row.projectSlug,
        projectName: row.projectName,
      })),
      nextCursor: rows.length > pageSize ? (page.at(-1)?.run.id ?? null) : null,
    }
  })

export const getRun = createServerFn({ method: 'GET' })
  .validator(z.object({ runId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const [found] = await db
      .select({
        run,
        graph: workflowSnapshot.graph,
        version: workflowSnapshot.version,
        workflowName: workflow.name,
        projectSlug: project.slug,
        projectName: project.name,
      })
      .from(run)
      .innerJoin(workflow, eq(workflow.id, run.workflowId))
      .innerJoin(project, eq(project.id, run.projectId))
      .innerJoin(workflowSnapshot, eq(workflowSnapshot.id, run.snapshotId))
      .where(and(eq(run.id, data.runId), eq(project.ownerId, user.id)))
    if (!found) throw notFound()
    const steps = await db
      .select()
      .from(runStep)
      .where(eq(runStep.runId, found.run.id))
      .orderBy(runStep.seq)
    return {
      run: toRunView(found.run),
      input: found.run.input ?? null,
      graph: found.graph,
      version: found.version,
      workflowName: found.workflowName,
      projectSlug: found.projectSlug,
      projectName: found.projectName,
      steps: steps.map(toStepView),
    }
  })

function parseManualInput(raw: JsonValue | undefined): JsonValue {
  if (typeof raw !== 'string') return {}
  const text = raw.trim()
  if (!text) return {}
  try {
    return JSON.parse(text) as JsonValue
  } catch {
    throw new Error('The Manual Trigger input is not valid JSON.')
  }
}

export const startRun = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      workflowId: z.string(),
      triggerNodeId: z.string(),
      mode: z.enum(['draft', 'published']),
      input: jsonSchema.optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)

    let snapshotId = found.workflow.publishedSnapshotId
    let graph = found.workflow.draftGraph
    if (data.mode === 'draft') {
      snapshotId = (await upsertSnapshot(found.workflow.id, graph)).id
    } else {
      if (!snapshotId) throw new Error('Publish the workflow before running it.')
      const [snapshot] = await db
        .select({ graph: workflowSnapshot.graph })
        .from(workflowSnapshot)
        .where(eq(workflowSnapshot.id, snapshotId))
      if (!snapshot) throw new Error('The published copy is missing. Publish again.')
      graph = snapshot.graph
    }

    const node = graph.nodes.find((item) => item.id === data.triggerNodeId)
    if (!node || !isTriggerType(node.type)) {
      throw new Error('Pick a trigger to start the run from.')
    }

    const payload: JsonValue =
      node.type === 'manual_trigger'
        ? (data.input ?? parseManualInput(node.config.input))
        : { method: 'POST', headers: {}, query: {}, body: data.input ?? {} }

    const runId = await enqueueRun({
      workflowId: found.workflow.id,
      projectId: found.project.id,
      snapshotId,
      trigger: 'manual',
      triggerNodeId: node.id,
      input: payload,
    })
    return { runId }
  })

export const stopRun = createServerFn({ method: 'POST' })
  .validator(z.object({ runId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const [found] = await db
      .select({ id: run.id })
      .from(run)
      .innerJoin(project, eq(project.id, run.projectId))
      .where(and(eq(run.id, data.runId), eq(project.ownerId, user.id)))
    if (!found) throw notFound()
    await cancelRun(found.id)
  })

export const listenForTestWebhook = createServerFn({ method: 'POST' })
  .validator(z.object({ workflowId: z.string(), nodeId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedWorkflow(user.id, data.workflowId)
    const [trigger] = await db
      .select({ token: workflowTrigger.token })
      .from(workflowTrigger)
      .where(
        and(
          eq(workflowTrigger.workflowId, found.workflow.id),
          eq(workflowTrigger.nodeId, data.nodeId),
        ),
      )
    if (!trigger) throw new Error('Save the workflow before listening for a test request.')
    return { runId: await waitForTestWebhook(trigger.token, 120_000) }
  })
