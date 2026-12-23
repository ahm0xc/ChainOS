import { createPluginContext } from "@repo/engine";
import type { GraphNode, JsonValue } from "@repo/engine";
import { installedPluginField, nodeOf, webhookNodesOf } from "@repo/engine/registry";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { env } from "~/env";
import { decryptSecret, encryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import { project, workflow, workflowSnapshot, workflowTrigger } from "~/lib/db/schema";
import type { TriggerActivation } from "~/lib/db/schema";
import { resolveInstalledPlugins, saveRefreshedValues } from "~/lib/plugins/service";
import { ensureTriggers } from "~/lib/workflows/triggers";

import { createProjectStorage } from "./host";
import { engineLimits } from "./limits";

const hookTimeoutMs = 20_000;

type TriggerRow = typeof workflowTrigger.$inferSelect;

function installedPluginIdOf(node: GraphNode) {
  const id = node.config[installedPluginField];
  return typeof id === "string" && id ? id : null;
}

function activationKey(
  activation: Pick<TriggerActivation, "nodeType" | "config" | "installedPluginId">,
) {
  return JSON.stringify([activation.nodeType, activation.config, activation.installedPluginId]);
}

// A plugin can keep a signing secret in the state, so new activations store it encrypted.
// Activations saved before that keep their plain state.
export function activationStateOf(activation: TriggerActivation | null): JsonValue {
  if (!activation?.sealedState) return activation?.state ?? null;
  try {
    return JSON.parse(decryptSecret(activation.sealedState)) as JsonValue;
  } catch {
    return null;
  }
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function hookContext(
  projectId: string,
  nodeType: string,
  config: Record<string, JsonValue>,
  installedPluginId: string | null,
  token: string,
) {
  const definition = nodeOf(nodeType);
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) return null;
  const installedPlugins = await resolveInstalledPlugins(
    projectId,
    installedPluginId ? [installedPluginId] : [],
  );
  const installed = installedPluginId
    ? (installedPlugins[installedPluginId]?.values ?? null)
    : null;
  return {
    webhook,
    context: {
      ...createPluginContext({
        plugin: definition.plugin,
        host: { storage: createProjectStorage(projectId) },
        limits: engineLimits(),
        signal: AbortSignal.timeout(hookTimeoutMs),
      }),
      config: definition.config.parse(config),
      installed,
      saveInstalled: async (values: Record<string, string>) => {
        if (!installedPluginId || !installed) return;
        const replaced: Record<string, string> = {};
        for (const name of Object.keys(values)) {
          const current = installed[name];
          if (current !== undefined) replaced[name] = current;
        }
        Object.assign(installed, values);
        await saveRefreshedValues(projectId, installedPluginId, values, replaced);
      },
      webhookUrl: new URL(`/api/hooks/${token}`, env.BETTER_AUTH_URL).toString(),
    },
  };
}

async function deactivate(projectId: string, row: TriggerRow) {
  const activation = row.activation;
  if (!activation) return;
  try {
    const found = await hookContext(
      projectId,
      activation.nodeType,
      activation.config,
      activation.installedPluginId,
      row.token,
    );
    await found?.webhook.disable?.({ ...found.context, state: activationStateOf(activation) });
  } finally {
    await db
      .update(workflowTrigger)
      .set({ activation: null })
      .where(eq(workflowTrigger.id, row.id));
  }
}

export async function syncPluginWebhooks(workflowId: string) {
  const [found] = await db
    .select({
      projectId: workflow.projectId,
      isActive: workflow.isActive,
      workflowDeletedAt: workflow.deletedAt,
      projectDeletedAt: project.deletedAt,
      graph: workflowSnapshot.graph,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .leftJoin(workflowSnapshot, eq(workflowSnapshot.id, workflow.publishedSnapshotId))
    .where(eq(workflow.id, workflowId));
  if (!found) return;

  const live = Boolean(
    found.graph && found.isActive && !found.workflowDeletedAt && !found.projectDeletedAt,
  );
  const wanted =
    live && found.graph
      ? webhookNodesOf(found.graph).filter((node) => {
          const webhook = nodeOf(node.type)?.trigger?.webhook;
          return Boolean(webhook?.enable || webhook?.disable);
        })
      : [];
  if (wanted.length > 0 && found.graph) await ensureTriggers(workflowId, found.graph);
  const rows = await triggerRowsOf(workflowId);

  const failures: string[] = [];
  const wantedById = new Map(wanted.map((item) => [item.id, item]));

  for (const row of rows) {
    if (!row.activation) continue;
    const node = wantedById.get(row.nodeId);
    if (
      node &&
      activationKey(row.activation) ===
        activationKey({
          nodeType: node.type,
          config: node.config,
          installedPluginId: installedPluginIdOf(node),
        })
    ) {
      continue;
    }
    try {
      await deactivate(found.projectId, row);
    } catch (error) {
      failures.push(`Could not turn off ${row.nodeId}: ${messageOf(error)}`);
    }
  }

  const refreshed = await triggerRowsOf(workflowId);
  const refreshedByNode = new Map(refreshed.map((item) => [item.nodeId, item]));
  for (const node of wanted) {
    const row = refreshedByNode.get(node.id);
    if (!row || row.activation) continue;
    const installedPluginId = installedPluginIdOf(node);
    try {
      const hook = await hookContext(
        found.projectId,
        node.type,
        node.config,
        installedPluginId,
        row.token,
      );
      if (!hook) continue;
      const state = (await hook.webhook.enable?.(hook.context)) ?? null;
      await db
        .update(workflowTrigger)
        .set({
          activation: {
            nodeType: node.type,
            config: node.config,
            installedPluginId,
            state: null,
            sealedState: encryptSecret(JSON.stringify(state)),
          },
        })
        .where(eq(workflowTrigger.id, row.id));
    } catch (error) {
      failures.push(`Could not set up ${node.key}: ${messageOf(error)}`);
    }
  }

  if (failures.length > 0) throw new Error(failures.join(" "));
}

export async function renewPluginWebhooks() {
  const rows = await db
    .select({ row: workflowTrigger, projectId: workflow.projectId })
    .from(workflowTrigger)
    .innerJoin(workflow, eq(workflow.id, workflowTrigger.workflowId))
    .where(
      and(
        eq(workflowTrigger.type, "webhook"),
        isNotNull(workflowTrigger.activation),
        eq(workflow.isActive, true),
        isNull(workflow.deletedAt),
      ),
    );
  for (const { row, projectId } of rows) {
    const activation = row.activation;
    if (!activation || !nodeOf(activation.nodeType)?.trigger?.webhook?.renew) continue;
    try {
      const found = await hookContext(
        projectId,
        activation.nodeType,
        activation.config,
        activation.installedPluginId,
        row.token,
      );
      const state = await found?.webhook.renew?.({
        ...found.context,
        state: activationStateOf(activation),
      });
      if (state === undefined) continue;
      // The stored activation is matched again so a workflow turned off meanwhile stays off.
      await db
        .update(workflowTrigger)
        .set({
          activation: {
            ...activation,
            state: null,
            sealedState: encryptSecret(JSON.stringify(state)),
          },
        })
        .where(and(eq(workflowTrigger.id, row.id), eq(workflowTrigger.activation, activation)));
    } catch (error) {
      console.error(`Could not renew the webhook of ${activation.nodeType}. ${messageOf(error)}`);
    }
  }
}

async function triggerRowsOf(workflowId: string) {
  return db
    .select()
    .from(workflowTrigger)
    .where(and(eq(workflowTrigger.workflowId, workflowId), eq(workflowTrigger.type, "webhook")));
}

export async function syncPluginWebhooksOfProject(projectId: string) {
  const rows = await db
    .select({ id: workflow.id })
    .from(workflow)
    .where(eq(workflow.projectId, projectId));
  for (const row of rows) {
    await syncPluginWebhooks(row.id).catch(() => {});
  }
}
