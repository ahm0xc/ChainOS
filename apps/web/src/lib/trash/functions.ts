import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import { z } from 'zod'

import { requireUser } from '~/lib/auth/session'
import { db } from '~/lib/db'
import { project, workflow } from '~/lib/db/schema'
import { availableSlug } from '~/lib/projects/default-project'

async function trashedProject(userId: string, projectId: string) {
  const [found] = await db
    .select()
    .from(project)
    .where(
      and(
        eq(project.id, projectId),
        eq(project.ownerId, userId),
        isNotNull(project.deletedAt),
      ),
    )
  if (!found) throw notFound()
  return found
}

async function trashedWorkflow(userId: string, workflowId: string) {
  const [found] = await db
    .select({ id: workflow.id })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(
      and(
        eq(workflow.id, workflowId),
        eq(project.ownerId, userId),
        isNotNull(workflow.deletedAt),
      ),
    )
  if (!found) throw notFound()
  return found
}

export const listTrash = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await requireUser()
  const projects = await db
    .select({ id: project.id, name: project.name, deletedAt: project.deletedAt })
    .from(project)
    .where(and(eq(project.ownerId, user.id), isNotNull(project.deletedAt)))
    .orderBy(desc(project.deletedAt))
  const workflows = await db
    .select({
      id: workflow.id,
      name: workflow.name,
      projectName: project.name,
      deletedAt: workflow.deletedAt,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(
      and(
        eq(project.ownerId, user.id),
        isNull(project.deletedAt),
        isNotNull(workflow.deletedAt),
      ),
    )
    .orderBy(desc(workflow.deletedAt))
  return {
    projects: projects.map((row) => ({
      ...row,
      deletedAt: row.deletedAt?.getTime() ?? 0,
    })),
    workflows: workflows.map((row) => ({
      ...row,
      deletedAt: row.deletedAt?.getTime() ?? 0,
    })),
  }
})

export const restoreProject = createServerFn({ method: 'POST' })
  .validator(z.object({ projectId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await trashedProject(user.id, data.projectId)
    const slug = await availableSlug(user.id, found.slug)
    await db
      .update(project)
      .set({ deletedAt: null, slug })
      .where(eq(project.id, found.id))
    return { slug }
  })

export const restoreWorkflow = createServerFn({ method: 'POST' })
  .validator(z.object({ workflowId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await trashedWorkflow(user.id, data.workflowId)
    await db
      .update(workflow)
      .set({ deletedAt: null })
      .where(eq(workflow.id, found.id))
  })

export const purgeProject = createServerFn({ method: 'POST' })
  .validator(z.object({ projectId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await trashedProject(user.id, data.projectId)
    await db.delete(project).where(eq(project.id, found.id))
  })

export const purgeWorkflow = createServerFn({ method: 'POST' })
  .validator(z.object({ workflowId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await trashedWorkflow(user.id, data.workflowId)
    await db.delete(workflow).where(eq(workflow.id, found.id))
  })
