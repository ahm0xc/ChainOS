import type { EngineHost, JsonValue } from "@repo/engine";
import { and, count, eq, isNull } from "drizzle-orm";

import { createRunFiles } from "~/lib/binary-data/run-files";
import { db } from "~/lib/db";
import { run, storageEntry, workflow, workflowSnapshot } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { saveRefreshedValues } from "~/lib/plugins/service";
import { maxStoredValueBytes } from "~/lib/storage/schemas";

import { respondToHeldRequest } from "./held-requests";
import { runMysqlQuery } from "./mysql";
import { runPostgresQuery } from "./postgres";

const maxDepth = 5;
export const maxStorageEntries = 50_000;

type RunRow = typeof run.$inferSelect;

export type RunContext = {
  row: RunRow;
  rootRunId: string;
  depth: number;
  signal: AbortSignal;
  deadline: number;
};

type ExecuteChild = (
  row: RunRow,
  parent: RunContext,
) => Promise<{ output: JsonValue; error: string | null; waiting?: boolean }>;

function entryKey(projectId: string, key: string) {
  return and(eq(storageEntry.projectId, projectId), eq(storageEntry.key, key));
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function assertRoomForKey(tx: Transaction, projectId: string, maxEntries: number) {
  const [stored] = await tx
    .select({ total: count() })
    .from(storageEntry)
    .where(eq(storageEntry.projectId, projectId));
  if ((stored?.total ?? 0) >= maxEntries) {
    throw new Error(
      `A project can store at most ${maxEntries} keys. Delete some before adding more.`,
    );
  }
}

export function createProjectStorage(
  projectId: string,
  maxEntries = maxStorageEntries,
): EngineHost["storage"] {
  async function write(key: string, value: JsonValue) {
    if (JSON.stringify(value ?? null).length > maxStoredValueBytes) {
      throw new Error("A stored value can be at most 256 KB.");
    }
    await db.transaction(
      async (tx) => {
        const updated = await tx
          .update(storageEntry)
          .set({ value, updatedAt: new Date() })
          .where(entryKey(projectId, key))
          .returning({ key: storageEntry.key });
        if (updated.length > 0) return;
        await assertRoomForKey(tx, projectId, maxEntries);
        await tx.insert(storageEntry).values({ projectId, key, value });
      },
      { behavior: "immediate" },
    );
  }

  return {
    async get(key) {
      const [entry] = await db
        .select({ value: storageEntry.value })
        .from(storageEntry)
        .where(entryKey(projectId, key));
      return entry?.value ?? null;
    },
    set: write,
    async delete(key) {
      await db.delete(storageEntry).where(entryKey(projectId, key));
    },
    increment(key, by) {
      return db.transaction(
        async (tx) => {
          const [entry] = await tx
            .select({ value: storageEntry.value })
            .from(storageEntry)
            .where(entryKey(projectId, key));
          const current = entry?.value ?? 0;
          if (typeof current !== "number") {
            throw new Error(`The value stored under ${key} is not a number.`);
          }
          const next = current + by;
          if (!entry) await assertRoomForKey(tx, projectId, maxEntries);
          await tx
            .insert(storageEntry)
            .values({ projectId, key, value: next })
            .onConflictDoUpdate({
              target: [storageEntry.projectId, storageEntry.key],
              set: { value: next, updatedAt: new Date() },
            });
          return next;
        },
        { behavior: "immediate" },
      );
    },
  };
}

export function createHost(context: RunContext, executeChild: ExecuteChild): EngineHost {
  const projectId = context.row.projectId;

  return {
    storage: createProjectStorage(projectId),
    files: createRunFiles({ projectId, runId: context.rootRunId }),
    postgres: runPostgresQuery,
    mysql: runMysqlQuery,
    async runWorkflow(workflowId, input, signal) {
      if (context.depth + 1 >= maxDepth) {
        throw new Error(`Workflows can call each other at most ${maxDepth} levels deep.`);
      }
      const [target] = await db
        .select({
          id: workflow.id,
          name: workflow.name,
          snapshotId: workflowSnapshot.id,
          graph: workflowSnapshot.graph,
        })
        .from(workflow)
        .leftJoin(workflowSnapshot, eq(workflowSnapshot.id, workflow.publishedSnapshotId))
        .where(
          and(
            eq(workflow.id, workflowId),
            eq(workflow.projectId, projectId),
            isNull(workflow.deletedAt),
          ),
        );
      if (!target) throw new Error("The workflow to run was not found in this project.");
      if (!target.snapshotId || !target.graph) {
        throw new Error(`Publish ${target.name} before running it from another workflow.`);
      }
      const entry = target.graph.nodes.find((node) => node.type === "manual_trigger");
      if (!entry) {
        throw new Error(`${target.name} needs a Manual Trigger to be run from another workflow.`);
      }
      const [child] = await db
        .insert(run)
        .values({
          id: uuidv7(),
          workflowId: target.id,
          projectId,
          snapshotId: target.snapshotId,
          trigger: "workflow",
          triggerNodeId: entry.id,
          parentRunId: context.row.id,
          status: "running",
          input,
          startedAt: new Date(),
        })
        .returning();
      if (!child) throw new Error("Could not start the workflow.");
      const result = await executeChild(child, { ...context, signal: signal ?? context.signal });
      if (result.waiting) return { waitingRunId: child.id };
      if (result.error) throw new Error(`${target.name} failed: ${result.error}`);
      return { output: result.output };
    },
    respond(response) {
      respondToHeldRequest(context.rootRunId, response);
    },
    saveInstalledPlugin: (id, values, replaced) =>
      saveRefreshedValues(projectId, id, values, replaced),
  };
}
