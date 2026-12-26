import { createPluginContext } from "@repo/engine";
import type { JsonValue } from "@repo/engine";
import { registry as builtInRegistry } from "@repo/engine/registry";
import type { Registry } from "@repo/engine/registry";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { env } from "~/env";
import { decryptSecret, encryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import { project, workflow, workflowSnapshot, workflowTrigger } from "~/lib/db/schema";
import type { TriggerActivation } from "~/lib/db/schema";
import { installedPluginIdOf } from "~/lib/plugins/availability";
import { installedValuesOf, saveRefreshedValues } from "~/lib/plugins/service";
import { ensureTriggers } from "~/lib/workflows/triggers";

import { createProjectStorage } from "./host";
import { engineLimits } from "./limits";
import { runMysqlQuery } from "./mysql";
import { runPostgresQuery } from "./postgres";

const hookTimeoutMs = 20_000;
const renewDeadlineMs = hookTimeoutMs + 5000;
const renewalsAtOnce = 5;

// A webhook the service would not remove stays recorded so that removing it can be tried again.
// disableFailed marks the activation itself, retired lists older ones that a new one took over from.
type TriggerRow = typeof workflowTrigger.$inferSelect;
type StoredActivation = TriggerActivation & {
  disableFailed?: boolean;
  retired?: TriggerActivation[];
};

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
  registry: Registry,
  projectId: string,
  nodeType: string,
  config: Record<string, JsonValue>,
  installedPluginId: string | null,
  token: string,
) {
  const definition = registry.nodeOf(nodeType);
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) return null;
  const installed = await installedValuesOf(projectId, definition.install, installedPluginId);
  return {
    webhook,
    context: {
      ...createPluginContext({
        plugin: definition.plugin,
        host: {
          storage: createProjectStorage(projectId),
          postgres: runPostgresQuery,
          mysql: runMysqlQuery,
        },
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

function partsOf({ disableFailed = false, retired = [], ...current }: StoredActivation) {
  return { current, retired, disableFailed };
}

function unremovedOf([first, ...retired]: TriggerActivation[]): StoredActivation | null {
  return first ? { ...first, disableFailed: true, retired } : null;
}

async function saveActivation(rowId: string, activation: StoredActivation | null) {
  await db.update(workflowTrigger).set({ activation }).where(eq(workflowTrigger.id, rowId));
}

async function disableActivations(
  registry: Registry,
  projectId: string,
  token: string,
  activations: TriggerActivation[],
) {
  const remaining: TriggerActivation[] = [];
  const errors: unknown[] = [];
  for (const activation of activations) {
    try {
      const found = await hookContext(
        registry,
        projectId,
        activation.nodeType,
        activation.config,
        activation.installedPluginId,
        token,
      );
      await found?.webhook.disable?.({ ...found.context, state: activationStateOf(activation) });
    } catch (error) {
      remaining.push(activation);
      errors.push(error);
    }
  }
  return { remaining, errors };
}

export async function syncPluginWebhooks(workflowId: string, registry: Registry = builtInRegistry) {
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
      ? registry.webhookNodesOf(found.graph).filter((node) => {
          const webhook = registry.nodeOf(node.type)?.trigger?.webhook;
          return Boolean(webhook?.enable || webhook?.disable);
        })
      : [];
  if (wanted.length > 0 && found.graph) await ensureTriggers(workflowId, found.graph);
  const rows = await triggerRowsOf(workflowId);

  const failures: string[] = [];
  const wantedById = new Map(wanted.map((item) => [item.id, item]));

  for (const row of rows) {
    if (!row.activation) continue;
    const { current, retired, disableFailed } = partsOf(row.activation);
    const node = wantedById.get(row.nodeId);
    const isSame =
      node !== undefined &&
      activationKey(current) ===
        activationKey({
          nodeType: node.type,
          config: node.config,
          installedPluginId: installedPluginIdOf(node),
        });
    if (isSame && !disableFailed) continue;
    // Older ones share the address of the new one, so they are only removed while nothing is wanted there.
    const { remaining, errors } = await disableActivations(
      registry,
      found.projectId,
      row.token,
      isSame ? [current] : [current, ...retired],
    );
    if (isSame && remaining.length > 0) {
      await saveActivation(row.id, { ...current, retired });
      console.error(`Kept the webhook of ${row.nodeId}. ${messageOf(errors[0])}`);
      continue;
    }
    await saveActivation(row.id, unremovedOf(isSame ? retired : remaining));
    if (errors.length === 0) continue;
    const message = `Could not turn off ${row.nodeId}: ${messageOf(errors[0])}`;
    // Only the first failure is reported, so that a service that stays unreachable blocks nothing.
    if (disableFailed) console.error(message);
    else failures.push(message);
  }

  const refreshed = await triggerRowsOf(workflowId);
  const refreshedByNode = new Map(refreshed.map((item) => [item.nodeId, item]));
  for (const node of wanted) {
    const row = refreshedByNode.get(node.id);
    if (!row) continue;
    const previous = row.activation ? partsOf(row.activation) : null;
    if (previous && !previous.disableFailed) continue;
    const unremoved = previous ? [previous.current, ...previous.retired] : [];
    const installedPluginId = installedPluginIdOf(node);
    try {
      const hook = await hookContext(
        registry,
        found.projectId,
        node.type,
        node.config,
        installedPluginId,
        row.token,
      );
      if (!hook) continue;
      const state = (await hook.webhook.enable?.(hook.context)) ?? null;
      await saveActivation(row.id, {
        nodeType: node.type,
        config: node.config,
        installedPluginId,
        state: null,
        sealedState: encryptSecret(JSON.stringify(state)),
        ...(unremoved.length > 0 ? { retired: unremoved } : {}),
      });
    } catch (error) {
      failures.push(`Could not set up ${node.key}: ${messageOf(error)}`);
    }
  }

  if (failures.length > 0) throw new Error(failures.join(" "));
}

function webhookRowsWhere(condition: SQL | undefined) {
  return db
    .select({ row: workflowTrigger, projectId: workflow.projectId })
    .from(workflowTrigger)
    .innerJoin(workflow, eq(workflow.id, workflowTrigger.workflowId))
    .where(
      and(eq(workflowTrigger.type, "webhook"), isNotNull(workflowTrigger.activation), condition),
    );
}

type WebhookRow = Awaited<ReturnType<typeof webhookRowsWhere>>[number];

// A matching activation is required when writing, so a workflow changed meanwhile is left alone.
async function replaceActivation(row: TriggerRow, activation: StoredActivation | null) {
  if (!row.activation) return;
  await db
    .update(workflowTrigger)
    .set({ activation })
    .where(and(eq(workflowTrigger.id, row.id), eq(workflowTrigger.activation, row.activation)));
}

async function retryRemoval({ row, projectId }: WebhookRow, registry: Registry) {
  if (!row.activation) return;
  const { current, retired, disableFailed } = partsOf(row.activation);
  if (!disableFailed) return;
  const { remaining, errors } = await disableActivations(registry, projectId, row.token, [
    current,
    ...retired,
  ]);
  if (errors.length > 0) {
    console.error(`Could not remove the webhook of ${current.nodeType}. ${messageOf(errors[0])}`);
  }
  await replaceActivation(row, unremovedOf(remaining));
}

async function renewWebhook({ row, projectId }: WebhookRow, registry: Registry) {
  const activation: StoredActivation | null = row.activation;
  if (!activation || activation.disableFailed) return;
  if (!registry.nodeOf(activation.nodeType)?.trigger?.webhook?.renew) return;
  const found = await hookContext(
    registry,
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
  if (state === undefined) return;
  await replaceActivation(row, {
    ...activation,
    state: null,
    sealedState: encryptSecret(JSON.stringify(state)),
  });
}

// A task past its deadline is no longer waited for, but still saves its result if it ends later.
async function settleEach(
  rows: WebhookRow[],
  handle: (row: WebhookRow) => Promise<void>,
  deadlineMs: number,
) {
  const queue = [...rows];
  async function work() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { nodeId } = next.row;
      const task = handle(next).catch((error: unknown) => {
        console.error(`Could not renew the webhook of ${nodeId}. ${messageOf(error)}`);
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        task,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, deadlineMs);
        }),
      ]);
      clearTimeout(timer);
    }
  }
  await Promise.all(Array.from({ length: Math.min(renewalsAtOnce, rows.length) }, work));
}

export async function renewPluginWebhooks(
  registry: Registry = builtInRegistry,
  deadlineMs = renewDeadlineMs,
) {
  const off = await webhookRowsWhere(
    or(eq(workflow.isActive, false), isNotNull(workflow.deletedAt)),
  );
  await settleEach(off, (row) => retryRemoval(row, registry), deadlineMs);
  const live = await webhookRowsWhere(and(eq(workflow.isActive, true), isNull(workflow.deletedAt)));
  await settleEach(live, (row) => renewWebhook(row, registry), deadlineMs);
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
