import type { JsonValue } from "@repo/engine/graph";
import { nodeOf } from "@repo/engine/registry";
import { and, eq, isNull } from "drizzle-orm";

import { env } from "~/env";
import { db } from "~/lib/db";
import { project, run, workflow, workflowSnapshot } from "~/lib/db/schema";
import type { RunError, RunTrigger } from "~/lib/db/schema";

import { enqueueRun } from "./queue";

type RunRow = typeof run.$inferSelect;

const quietTriggers: RunTrigger[] = ["manual", "mcp", "error"];

export function sendsErrorWorkflow(row: Pick<RunRow, "trigger" | "parentRunId">) {
  return row.parentRunId === null && !quietTriggers.includes(row.trigger);
}

export function errorTriggerOf(graph: { nodes: { id: string; type: string }[] }) {
  return graph.nodes.find((node) => nodeOf(node.type)?.trigger?.kind === "error") ?? null;
}

export async function startErrorWorkflow(row: RunRow, error: RunError | null) {
  if (!sendsErrorWorkflow(row)) return null;
  const [failed] = await db
    .select({
      name: workflow.name,
      errorWorkflowId: workflow.errorWorkflowId,
      projectSlug: project.slug,
      graph: workflowSnapshot.graph,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .innerJoin(workflowSnapshot, eq(workflowSnapshot.id, row.snapshotId))
    .where(eq(workflow.id, row.workflowId));
  if (!failed?.errorWorkflowId) return null;
  const [target] = await db
    .select({
      id: workflow.id,
      snapshotId: workflowSnapshot.id,
      graph: workflowSnapshot.graph,
    })
    .from(workflow)
    .innerJoin(workflowSnapshot, eq(workflowSnapshot.id, workflow.publishedSnapshotId))
    .where(
      and(
        eq(workflow.id, failed.errorWorkflowId),
        eq(workflow.projectId, row.projectId),
        isNull(workflow.deletedAt),
      ),
    );
  const entry = target ? errorTriggerOf(target.graph) : null;
  if (!target || !entry) return null;
  const failedNode = failed.graph.nodes.find((node) => node.id === error?.nodeId) ?? null;
  const input: JsonValue = {
    workflow: { id: row.workflowId, name: failed.name },
    run: {
      id: row.id,
      url: new URL(
        `/p/${failed.projectSlug}/${row.workflowId}/runs/${row.id}`,
        env.BETTER_AUTH_URL,
      ).toString(),
      trigger: row.trigger,
      startedAt: row.startedAt?.toISOString() ?? null,
      finishedAt: new Date().toISOString(),
    },
    error: {
      message: error?.message ?? "The run failed.",
      nodeId: failedNode?.id ?? null,
      nodeKey: failedNode?.key ?? null,
      nodeType: failedNode?.type ?? null,
    },
  };
  return enqueueRun({
    workflowId: target.id,
    projectId: row.projectId,
    snapshotId: target.snapshotId,
    trigger: "error",
    triggerNodeId: entry.id,
    input,
    sourceRunId: row.id,
  });
}
