import { createPluginContext, createRedactor, sensitiveValuesOf } from "@repo/engine";
import type { GraphNode, JsonValue } from "@repo/engine";
import { installedPluginField, registry as builtInRegistry } from "@repo/engine/registry";
import type { Registry } from "@repo/engine/registry";
import { and, count, eq, sql } from "drizzle-orm";

import { env } from "~/env";
import { isRunLimitError } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import { run, workflowSchedule, workflowSnapshot } from "~/lib/db/schema";
import type { PollCursor } from "~/lib/db/schema";
import { resolveInstalledPlugins } from "~/lib/plugins/service";

import { createProjectStorage } from "./host";
import { engineLimits } from "./limits";
import { enqueueRun } from "./queue";

export const maxItemsPerPoll = 20;
const pollTimeoutMs = 30_000;

type PollRow = { id: string; workflowId: string; nodeId: string; poll: PollCursor };

export type PollTarget = { schedule: PollRow; projectId: string; snapshotId: string };

function installedPluginIdOf(node: GraphNode) {
  const id = node.config[installedPluginField];
  return typeof id === "string" && id ? id : null;
}

export function pollKeyOf(node: GraphNode) {
  return JSON.stringify([node.type, node.config, installedPluginIdOf(node)]);
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function roomIn(workflowId: string) {
  const [queued] = await db
    .select({ total: count() })
    .from(run)
    .where(and(eq(run.workflowId, workflowId), eq(run.status, "queued")));
  return env.MAX_QUEUED_RUNS_PER_WORKFLOW - (queued?.total ?? 0);
}

async function saveCursor(row: PollRow, poll: PollCursor) {
  // Writing only over the cursor we read drops this result if the trigger was changed or reset meanwhile.
  await db
    .update(workflowSchedule)
    .set({ poll })
    .where(
      and(
        eq(workflowSchedule.id, row.id),
        sql`${workflowSchedule.poll} = ${JSON.stringify(row.poll)}`,
      ),
    );
}

function withTimeout<T>(promise: Promise<T>, label: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} took longer than ${pollTimeoutMs / 1000} seconds.`)),
      pollTimeoutMs,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isPollResult(value: unknown): value is { items: JsonValue[]; state: JsonValue } {
  return (
    typeof value === "object" &&
    value !== null &&
    "items" in value &&
    Array.isArray(value.items) &&
    "state" in value &&
    value.state !== undefined
  );
}

export async function firePoll(target: PollTarget, registry: Registry = builtInRegistry) {
  const { schedule, projectId, snapshotId } = target;
  const [snapshot] = await db
    .select({ graph: workflowSnapshot.graph })
    .from(workflowSnapshot)
    .where(eq(workflowSnapshot.id, snapshotId));
  const node = snapshot?.graph.nodes.find((item) => item.id === schedule.nodeId);
  const definition = node ? registry.nodeOf(node.type) : null;
  const poll = definition?.trigger?.poll;
  if (!node || !definition || !poll || pollKeyOf(node) !== schedule.poll.key) return 0;

  const isFirstCheck = schedule.poll.state === null;
  const limit = isFirstCheck
    ? maxItemsPerPoll
    : Math.min(maxItemsPerPoll, await roomIn(schedule.workflowId));
  if (limit <= 0) return 0;

  let redact = (text: string) => text;
  let state = schedule.poll.state;
  let started = 0;
  let error: string | null = null;
  try {
    const installedPluginId = installedPluginIdOf(node);
    const installed = installedPluginId
      ? ((await resolveInstalledPlugins(projectId, [installedPluginId]))[installedPluginId]
          ?.values ?? null)
      : null;
    if (definition.install && !installed) {
      throw new Error(`Choose a ${definition.install.label} plugin for ${node.key}.`);
    }
    redact = createRedactor(sensitiveValuesOf(Object.values(installed ?? {}))).text;
    const result: unknown = await withTimeout(
      poll.poll({
        ...createPluginContext({
          plugin: definition.plugin,
          host: { storage: createProjectStorage(projectId) },
          limits: engineLimits(),
          signal: AbortSignal.timeout(pollTimeoutMs),
        }),
        config: definition.config.parse(node.config),
        installed,
        state: schedule.poll.state,
        limit,
      }),
      `Checking ${node.key}`,
    );
    if (!isPollResult(result)) throw new Error(`${definition.label} returned an invalid result.`);
    if (result.items.length > limit) {
      throw new Error(
        `${definition.label} returned ${result.items.length} items when at most ${limit} were asked for.`,
      );
    }
    for (const item of isFirstCheck ? [] : result.items) {
      await enqueueRun({
        workflowId: schedule.workflowId,
        projectId,
        snapshotId,
        trigger: "poll",
        triggerNodeId: schedule.nodeId,
        input: item,
      });
      started++;
    }
    state = result.state;
  } catch (caught) {
    error = isRunLimitError(caught)
      ? `${messageOf(caught)} New items will be picked up again on a later check.`
      : redact(messageOf(caught));
    if (!isRunLimitError(caught)) {
      console.error(`Could not check ${node.key} of workflow ${schedule.workflowId}`, error);
    }
  }
  await saveCursor(schedule, { key: schedule.poll.key, state, error });
  return started;
}
