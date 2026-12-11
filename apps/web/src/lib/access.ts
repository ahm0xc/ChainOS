import { notFound } from '@tanstack/react-router'
import { and, eq, isNull } from 'drizzle-orm'

import { db } from '~/lib/db'
import { project, workflow } from '~/lib/db/schema'

export async function ownedProject(userId: string, projectId: string) {
  const [found] = await db
    .select()
    .from(project)
    .where(
      and(
        eq(project.id, projectId),
        eq(project.ownerId, userId),
        isNull(project.deletedAt),
      ),
    )
  if (!found) throw notFound()
  return found
}

export async function ownedProjectBySlug(userId: string, slug: string) {
  const [found] = await db
    .select()
    .from(project)
    .where(
      and(
        eq(project.slug, slug),
        eq(project.ownerId, userId),
        isNull(project.deletedAt),
      ),
    )
  if (!found) throw notFound()
  return found
}

export async function ownedWorkflow(userId: string, workflowId: string) {
  const [found] = await db
    .select({ workflow, project })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(
      and(
        eq(workflow.id, workflowId),
        eq(project.ownerId, userId),
        isNull(project.deletedAt),
        isNull(workflow.deletedAt),
      ),
    )
  if (!found) throw notFound()
  return found
}
