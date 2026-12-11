import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { requireUser } from '~/lib/auth/session'
import { db } from '~/lib/db'
import { userSettings } from '~/lib/db/schema'

import { settingLimits } from './limits'
import type { SettingName } from './limits'
import { settingsOf } from './queries'

function bounded(name: SettingName) {
  return z.number().int().min(settingLimits[name].min).max(settingLimits[name].max)
}

export const getSettings = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await requireUser()
  return settingsOf(user.id)
})

export const updateSettings = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      runRetentionDays: bounded('runRetentionDays'),
      maxRunsPerWorkflow: bounded('maxRunsPerWorkflow'),
      stepPayloadLimitKb: bounded('stepPayloadLimitKb'),
      trashRetentionDays: bounded('trashRetentionDays'),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    await db
      .insert(userSettings)
      .values({ userId: user.id, ...data })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { ...data, updatedAt: new Date() },
      })
    return data
  })
