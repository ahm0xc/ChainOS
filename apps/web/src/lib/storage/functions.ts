import { createServerFn } from '@tanstack/react-start'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'

import { ownedProject } from '~/lib/access'
import { requireUser } from '~/lib/auth/session'
import { db } from '~/lib/db'
import { storageEntry } from '~/lib/db/schema'

export const listStorageEntries = createServerFn({ method: 'GET' })
  .validator(z.object({ projectId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const owner = await ownedProject(user.id, data.projectId)
    const rows = await db
      .select()
      .from(storageEntry)
      .where(eq(storageEntry.projectId, owner.id))
      .orderBy(storageEntry.key)
      .limit(500)
    return rows.map((row) => ({
      key: row.key,
      preview: JSON.stringify(row.value ?? null).slice(0, 200),
      updatedAt: row.updatedAt.getTime(),
    }))
  })

export const deleteStorageEntry = createServerFn({ method: 'POST' })
  .validator(z.object({ projectId: z.string(), key: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const owner = await ownedProject(user.id, data.projectId)
    await db
      .delete(storageEntry)
      .where(
        and(eq(storageEntry.projectId, owner.id), eq(storageEntry.key, data.key)),
      )
  })
