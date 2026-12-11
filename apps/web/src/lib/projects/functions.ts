import { createServerFn } from '@tanstack/react-start'
import { and, count, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'

import { ownedProject, ownedProjectBySlug } from '~/lib/access'
import { requireUser } from '~/lib/auth/session'
import { db } from '~/lib/db'
import { project, workflow } from '~/lib/db/schema'
import { uuidv7 } from '~/lib/id'
import { slugPattern } from '~/lib/slug'

import { availableSlug, ensureDefaultProject } from './default-project'

const nameSchema = z.string().trim().min(1).max(60)

export const listProjects = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await requireUser()
  await ensureDefaultProject(user.id)
  return db
    .select({
      id: project.id,
      name: project.name,
      slug: project.slug,
      createdAt: project.createdAt,
      workflowCount: count(workflow.id),
    })
    .from(project)
    .leftJoin(
      workflow,
      and(eq(workflow.projectId, project.id), isNull(workflow.deletedAt)),
    )
    .where(and(eq(project.ownerId, user.id), isNull(project.deletedAt)))
    .groupBy(project.id)
    .orderBy(desc(project.createdAt))
})

export const getProject = createServerFn({ method: 'GET' })
  .validator(z.object({ slug: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const found = await ownedProjectBySlug(user.id, data.slug)
    return { id: found.id, name: found.name, slug: found.slug }
  })

export const createProject = createServerFn({ method: 'POST' })
  .validator(z.object({ name: nameSchema }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const slug = await availableSlug(user.id, data.name)
    const id = uuidv7()
    await db.insert(project).values({ id, ownerId: user.id, name: data.name, slug })
    return { id, name: data.name, slug }
  })

export const updateProject = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string(),
      name: nameSchema,
      slug: z.string().trim().min(1).max(48).regex(slugPattern),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const current = await ownedProject(user.id, data.projectId)
    if (data.slug !== current.slug) {
      const free = await availableSlug(user.id, data.slug, current.id)
      if (free !== data.slug) {
        throw new Error(`Another project already uses the address ${data.slug}.`)
      }
    }
    await db
      .update(project)
      .set({ name: data.name, slug: data.slug })
      .where(eq(project.id, current.id))
    return { id: current.id, name: data.name, slug: data.slug }
  })

export const trashProject = createServerFn({ method: 'POST' })
  .validator(z.object({ projectId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const current = await ownedProject(user.id, data.projectId)
    const [remaining] = await db
      .select({ total: count() })
      .from(project)
      .where(and(eq(project.ownerId, user.id), isNull(project.deletedAt)))
    if ((remaining?.total ?? 0) <= 1) {
      throw new Error('You need at least one project. Create another before moving this one to the trash.')
    }
    await db
      .update(project)
      .set({ deletedAt: new Date() })
      .where(eq(project.id, current.id))
    await db
      .update(workflow)
      .set({ isActive: false })
      .where(eq(workflow.projectId, current.id))
  })
