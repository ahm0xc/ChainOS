import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

import { ownedProject } from '~/lib/access'
import { requireUser } from '~/lib/auth/session'
import { encryptSecret } from '~/lib/crypto'
import { db } from '~/lib/db'
import { project, secret } from '~/lib/db/schema'
import { uuidv7 } from '~/lib/id'

export const secretNamePattern = /^[A-Z_][A-Z0-9_]*$/

export const listSecrets = createServerFn({ method: 'GET' })
  .validator(z.object({ projectId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const owner = await ownedProject(user.id, data.projectId)
    const rows = await db
      .select({ id: secret.id, name: secret.name, updatedAt: secret.updatedAt })
      .from(secret)
      .where(eq(secret.projectId, owner.id))
      .orderBy(secret.name)
    return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() }))
  })

export const setSecret = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.string(),
      name: z.string().trim().min(1).max(64).regex(secretNamePattern),
      value: z.string().min(1).max(8192),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const owner = await ownedProject(user.id, data.projectId)
    const valueEncrypted = encryptSecret(data.value)
    await db
      .insert(secret)
      .values({ id: uuidv7(), projectId: owner.id, name: data.name, valueEncrypted })
      .onConflictDoUpdate({
        target: [secret.projectId, secret.name],
        set: { valueEncrypted, updatedAt: new Date() },
      })
  })

export const deleteSecret = createServerFn({ method: 'POST' })
  .validator(z.object({ secretId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const [found] = await db
      .select({ id: secret.id })
      .from(secret)
      .innerJoin(project, eq(project.id, secret.projectId))
      .where(and(eq(secret.id, data.secretId), eq(project.ownerId, user.id)))
    if (!found) throw notFound()
    await db.delete(secret).where(eq(secret.id, found.id))
  })
