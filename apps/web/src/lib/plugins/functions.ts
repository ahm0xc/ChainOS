import { createServerFn } from '@tanstack/react-start'

import { requireUser } from '~/lib/auth/session'

import {
  createPluginInput,
  deletePluginInput,
  listPluginsInput,
  renamePluginInput,
  testPluginInput,
} from './schemas'
import * as service from './service'

export const listPlugins = createServerFn({ method: 'GET' })
  .validator(listPluginsInput)
  .handler(async ({ data }) => {
    const user = await requireUser()
    return service.listPlugins(user.id, data.projectId)
  })

export const createPlugin = createServerFn({ method: 'POST' })
  .validator(createPluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser()
    return service.createPlugin(user.id, data)
  })

export const renamePlugin = createServerFn({ method: 'POST' })
  .validator(renamePluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser()
    await service.renamePlugin(user.id, data)
  })

export const deletePlugin = createServerFn({ method: 'POST' })
  .validator(deletePluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser()
    await service.deletePlugin(user.id, data.installedPluginId)
  })

export const testPlugin = createServerFn({ method: 'POST' })
  .validator(testPluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser()
    return service.testPlugin(user.id, data)
  })
