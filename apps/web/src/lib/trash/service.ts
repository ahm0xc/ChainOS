import { notFound } from '@tanstack/react-router'
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'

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

export async function listTrash(userId: string) {
  const projects = await db
    .select({ id: project.id, name: project.name, deletedAt: project.deletedAt })
    .from(project)
    .where(and(eq(project.ownerId, userId), isNotNull(project.deletedAt)))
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
        eq(project.ownerId, userId),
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
}

export async function restoreProject(userId: string, projectId: string) {
  const found = await trashedProject(userId, projectId)
  const slug = await availableSlug(userId, found.slug)
  await db
    .update(project)
    .set({ deletedAt: null, slug })
    .where(eq(project.id, found.id))
  return { slug }
}

export async function restoreWorkflow(userId: string, workflowId: string) {
  const found = await trashedWorkflow(userId, workflowId)
  await db
    .update(workflow)
    .set({ deletedAt: null })
    .where(eq(workflow.id, found.id))
}

export async function purgeProject(userId: string, projectId: string) {
  const found = await trashedProject(userId, projectId)
  await db.delete(project).where(eq(project.id, found.id))
}

export async function purgeWorkflow(userId: string, workflowId: string) {
  const found = await trashedWorkflow(userId, workflowId)
  await db.delete(workflow).where(eq(workflow.id, found.id))
}
