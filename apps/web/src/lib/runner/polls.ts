import { createPluginContext, createRedactor, secretValuesOf } from "@repo/engine";
import type { GraphNode, JsonValue } from "@repo/engine";
import { registry as builtInRegistry } from "@repo/engine/registry";
import type { Registry } from "@repo/engine/registry";
import { and, eq, sql } from "drizzle-orm";

import { isRunLimitError } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import { run, workflowSchedule, workflowSnapshot } from "~/lib/db/schema";
import type { PollCursor } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { installedPluginIdOf } from "~/lib/plugins/availability";
import { installedValuesOf, saveRefreshedValues } from "~/lib/plugins/service";

import { createProjectStorage } from "./host";
import { engineLimits } from "./limits";
import { runMysqlQuery } from "./mysql";
import { runPostgresQuery } from "./postgres";
import { enqueueRunWithId, queueRoomOf } from "./queue";

export const maxItemsPerPoll = 20;
const pollTimeoutMs = 30_000;

type PendingItem = { id: string; input: JsonValue };

// pending holds items the state has already moved past and that have no run yet. Each keeps the id
// its run gets, so a check that stopped partway cannot start the same item twice.
type StoredCursor = PollCursor & { pending?: PendingItem[] };

type PollRow = { id: string; workflowId: string; nodeId: string; poll: StoredCursor };

export type PollTarget = { schedule: PollRow; projectId: string; snapshotId: string };

export function pollKeyOf(node: GraphNode) {
  return JSON.stringify([node.type, node.config, installedPluginIdOf(node)]);
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function saveCursor(row: PollRow, poll: StoredCursor) {
  // Writing only over the cursor we read drops this result if the trigger was changed or reset meanwhile.
  const saved = await db
    .update(workflowSchedule)
    .set({ poll })
    .where(
      and(
        eq(workflowSchedule.id, row.id),
        sql`${workflowSchedule.poll} = ${JSON.stringify(row.poll)}`,
      ),
    )
    .returning({ id: workflowSchedule.id });
  return saved.length > 0;
}

async function hasRun(runId: string) {
  const [found] = await db.select({ id: run.id }).from(run).where(eq(run.id, runId));
  return Boolean(found);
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

  let pending = schedule.poll.pending ?? [];
  const isFirstCheck = schedule.poll.state === null && pending.length === 0;
  const limit = isFirstCheck
    ? maxItemsPerPoll
    : Math.min(maxItemsPerPoll, await queueRoomOf(schedule.workflowId));
  if (limit <= 0) return 0;

  let redact = (text: string) => text;
  let stored = schedule;
  let state = schedule.poll.state;
  let started = 0;
  let error: string | null = null;
  try {
    if (pending.length === 0) {
      const installed = await installedValuesOf(
        projectId,
        definition.install,
        installedPluginIdOf(node),
      );
      if (definition.install && !installed) {
        throw new Error(`Choose a ${definition.install.label} plugin for ${node.key}.`);
      }
      redact = createRedactor(secretValuesOf(installed ?? {}, definition.install?.fields)).text;
      const result: unknown = await withTimeout(
        poll.poll({
          ...createPluginContext({
            plugin: definition.plugin,
            host: {
              storage: createProjectStorage(projectId),
              postgres: runPostgresQuery,
              mysql: runMysqlQuery,
            },
            limits: engineLimits(),
            signal: AbortSignal.timeout(pollTimeoutMs),
          }),
          config: definition.config.parse(node.config),
          installed,
          saveInstalled: async (values) => {
            const installedPluginId = installedPluginIdOf(node);
            if (!installedPluginId || !installed) return;
            const replaced: Record<string, string> = {};
            for (const name of Object.keys(values)) {
              const current = installed[name];
              if (current !== undefined) replaced[name] = current;
            }
            Object.assign(installed, values);
            await saveRefreshedValues(projectId, installedPluginId, values, replaced);
          },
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
      const items = isFirstCheck ? [] : result.items;
      if (items.length > 0) {
        const found = items.map((input) => ({ id: uuidv7(), input }));
        const cursor = {
          key: schedule.poll.key,
          state: result.state,
          error: null,
          pending: found,
        };
        if (!(await saveCursor(schedule, cursor))) return 0;
        stored = { ...schedule, poll: cursor };
        pending = found;
      }
      state = result.state;
    }
    for (const item of pending.slice(0, limit)) {
      if (!(await hasRun(item.id))) {
        await enqueueRunWithId(item.id, {
          workflowId: schedule.workflowId,
          projectId,
          snapshotId,
          trigger: "poll",
          triggerNodeId: schedule.nodeId,
          input: item.input,
        });
        started++;
      }
      pending = pending.slice(1);
    }
  } catch (caught) {
    error = isRunLimitError(caught)
      ? `${messageOf(caught)} New items will be picked up again on a later check.`
      : redact(messageOf(caught));
    if (!isRunLimitError(caught)) {
      console.error(`Could not check ${node.key} of workflow ${schedule.workflowId}`, error);
    }
  }
  await saveCursor(stored, {
    key: schedule.poll.key,
    state,
    error,
    ...(pending.length > 0 ? { pending } : {}),
  });
  return started;
}
