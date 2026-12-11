import { createPluginHttp } from '@repo/engine'
import type { InstallValues, InstalledPlugin } from '@repo/engine'
import type { WorkflowGraph } from '@repo/engine/graph'
import { installOf, installedPluginField, nodeOf } from '@repo/engine/registry'
import { notFound } from '@tanstack/react-router'
import { and, eq, inArray, isNull, ne } from 'drizzle-orm'

import { ownedProject } from '~/lib/access'
import { decryptSecret, encryptSecret } from '~/lib/crypto'
import { db } from '~/lib/db'
import { installedPlugin, project, workflow, workflowSnapshot } from '~/lib/db/schema'
import { uuidv7 } from '~/lib/id'
import { engineLimits } from '~/lib/runner/limits'

import type {
  CreatePluginInput,
  RenamePluginInput,
  TestPluginInput,
  UpdatePluginInput,
} from './schemas'

const testTimeoutMs = 20_000

function typeOrThrow(plugin: string, type: string) {
  const found = installOf(plugin, type)
  if (!found) throw new Error('That kind of plugin is not available in this app.')
  return found
}

function cleanValues(plugin: string, type: string, values: Record<string, string>) {
  const definition = typeOrThrow(plugin, type)
  const cleaned: InstallValues = {}
  for (const field of definition.fields) {
    const value = values[field.name]?.trim() ?? ''
    if (!value && !field.optional) throw new Error(`Enter the ${field.label}.`)
    if (value) cleaned[field.name] = value
  }
  return cleaned
}

function decryptValues(valuesEncrypted: string, name: string): InstallValues {
  try {
    return JSON.parse(decryptSecret(valuesEncrypted)) as InstallValues
  } catch {
    throw new Error(`The plugin ${name} could not be read. Delete it and add it again.`)
  }
}

async function assertNameFree(projectId: string, name: string, exceptId?: string) {
  const [taken] = await db
    .select({ id: installedPlugin.id })
    .from(installedPlugin)
    .where(
      and(
        eq(installedPlugin.projectId, projectId),
        eq(installedPlugin.name, name),
        exceptId ? ne(installedPlugin.id, exceptId) : undefined,
      ),
    )
  if (taken) throw new Error(`Another plugin is already called ${name}.`)
}

async function ownedPlugin(userId: string, installedPluginId: string) {
  const [found] = await db
    .select({ installedPlugin })
    .from(installedPlugin)
    .innerJoin(project, eq(project.id, installedPlugin.projectId))
    .where(and(eq(installedPlugin.id, installedPluginId), eq(project.ownerId, userId)))
  if (!found) throw notFound()
  return found.installedPlugin
}

type InstalledRef = { id: string; plugin: string; type: string }

function installedIdsUsedBy(graph: WorkflowGraph, installed: InstalledRef[]) {
  const used = new Set<string>()
  for (const node of graph.nodes) {
    const definition = nodeOf(node.type)
    if (!definition?.install) continue
    const needed = definition.install
    const ofKind = installed.filter(
      (item) => item.plugin === needed.plugin.id && item.type === needed.name,
    )
    const chosen = ofKind.find((item) => item.id === node.config[installedPluginField])
    const only = ofKind.length === 1 ? ofKind[0] : undefined
    const holder = chosen ?? only
    if (holder) used.add(holder.id)
  }
  return used
}

async function pluginUsageOf(projectId: string, installed: InstalledRef[]) {
  const usage = new Map<string, string[]>(installed.map((item) => [item.id, []]))
  if (installed.length === 0) return usage
  const rows = await db
    .select({
      name: workflow.name,
      draftGraph: workflow.draftGraph,
      publishedGraph: workflowSnapshot.graph,
    })
    .from(workflow)
    .leftJoin(workflowSnapshot, eq(workflowSnapshot.id, workflow.publishedSnapshotId))
    .where(and(eq(workflow.projectId, projectId), isNull(workflow.deletedAt)))
    .orderBy(workflow.name)
  for (const row of rows) {
    const inDraft = installedIdsUsedBy(row.draftGraph, installed)
    const inPublished = row.publishedGraph
      ? installedIdsUsedBy(row.publishedGraph, installed)
      : new Set<string>()
    for (const id of inDraft) usage.get(id)?.push(row.name)
    for (const id of inPublished) {
      if (!inDraft.has(id)) usage.get(id)?.push(`the published version of ${row.name}`)
    }
  }
  return usage
}

export async function listPlugins(userId: string, projectId: string) {
  const owner = await ownedProject(userId, projectId)
  const rows = await db
    .select({
      id: installedPlugin.id,
      name: installedPlugin.name,
      plugin: installedPlugin.plugin,
      type: installedPlugin.type,
      updatedAt: installedPlugin.updatedAt,
    })
    .from(installedPlugin)
    .where(eq(installedPlugin.projectId, owner.id))
    .orderBy(installedPlugin.name)
  const usage = await pluginUsageOf(owner.id, rows)
  return rows.map((row) => ({
    ...row,
    updatedAt: row.updatedAt.getTime(),
    usedBy: usage.get(row.id) ?? [],
  }))
}

export async function installedPluginOptionsOf(projectId: string) {
  return db
    .select({
      id: installedPlugin.id,
      name: installedPlugin.name,
      plugin: installedPlugin.plugin,
      type: installedPlugin.type,
    })
    .from(installedPlugin)
    .where(eq(installedPlugin.projectId, projectId))
    .orderBy(installedPlugin.name)
}

export async function createPlugin(userId: string, input: CreatePluginInput) {
  const owner = await ownedProject(userId, input.projectId)
  const values = cleanValues(input.plugin, input.type, input.values)
  await assertNameFree(owner.id, input.name)
  const id = uuidv7()
  await db.insert(installedPlugin).values({
    id,
    projectId: owner.id,
    plugin: input.plugin,
    type: input.type,
    name: input.name,
    valuesEncrypted: encryptSecret(JSON.stringify(values)),
  })
  return { id }
}

export async function renamePlugin(userId: string, input: RenamePluginInput) {
  const found = await ownedPlugin(userId, input.installedPluginId)
  await assertNameFree(found.projectId, input.name, found.id)
  await db.update(installedPlugin).set({ name: input.name }).where(eq(installedPlugin.id, found.id))
}

export async function updatePlugin(userId: string, input: UpdatePluginInput) {
  const found = await ownedPlugin(userId, input.installedPluginId)
  const name = input.name ?? found.name
  if (name !== found.name) await assertNameFree(found.projectId, name, found.id)
  const valuesEncrypted = input.values
    ? encryptSecret(JSON.stringify(cleanValues(found.plugin, found.type, input.values)))
    : found.valuesEncrypted
  await db
    .update(installedPlugin)
    .set({ name, valuesEncrypted, updatedAt: new Date() })
    .where(eq(installedPlugin.id, found.id))
  return { id: found.id, name, plugin: found.plugin, type: found.type }
}

export async function deletePlugin(userId: string, installedPluginId: string) {
  const found = await ownedPlugin(userId, installedPluginId)
  const installed = await installedPluginOptionsOf(found.projectId)
  const usedBy = (await pluginUsageOf(found.projectId, installed)).get(found.id) ?? []
  if (usedBy.length > 0) {
    const names = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(usedBy)
    throw new Error(
      `${found.name} is still used by ${names}. Remove its nodes there first, and publish again if the workflow is published.`,
    )
  }
  await db.delete(installedPlugin).where(eq(installedPlugin.id, found.id))
}

export async function testPlugin(userId: string, input: TestPluginInput) {
  let plugin: string
  let type: string
  let values: InstallValues
  if ('installedPluginId' in input) {
    const found = await ownedPlugin(userId, input.installedPluginId)
    plugin = found.plugin
    type = found.type
    values = decryptValues(found.valuesEncrypted, found.name)
  } else {
    await ownedProject(userId, input.projectId)
    plugin = input.plugin
    type = input.type
    values = cleanValues(plugin, type, input.values)
  }
  const definition = typeOrThrow(plugin, type)
  if (!definition.test) return { ok: true, message: 'This kind of plugin has no test.' }
  const signal = AbortSignal.timeout(testTimeoutMs)
  const http = createPluginHttp({
    pluginName: definition.plugin.name,
    hosts: definition.plugin.isCore ? null : definition.plugin.hosts,
    limits: engineLimits(),
    signal,
  })
  try {
    const message = await definition.test({ values, http, signal })
    return { ok: true, message: message || 'The plugin works.' }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    const redacted = Object.values(values)
      .filter((value) => value.length >= 4)
      .reduce((text, value) => text.split(value).join('[secret]'), raw)
    return { ok: false, message: redacted }
  }
}

export async function resolveInstalledPlugins(
  projectId: string,
  ids: string[],
): Promise<Record<string, InstalledPlugin>> {
  if (ids.length === 0) return {}
  const rows = await db
    .select()
    .from(installedPlugin)
    .where(and(eq(installedPlugin.projectId, projectId), inArray(installedPlugin.id, ids)))
  return Object.fromEntries(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        plugin: row.plugin,
        type: row.type,
        name: row.name,
        values: decryptValues(row.valuesEncrypted, row.name),
      },
    ]),
  )
}
