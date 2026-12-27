import type { WorkflowGraph } from "@repo/engine/graph";
import { formNodesOf, webhookNodesOf } from "@repo/engine/registry";
import { and, eq, isNull, notInArray } from "drizzle-orm";

import { db } from "~/lib/db";
import { workflowTrigger } from "~/lib/db/schema";
import { randomToken, uuidv7 } from "~/lib/id";

type UrlTrigger = { nodeId: string; type: "webhook" | "form" };

function urlTriggersOf(graph: WorkflowGraph) {
  return [
    ...webhookNodesOf(graph).map((node) => ({ nodeId: node.id, type: "webhook" as const })),
    ...formNodesOf(graph).map((node) => ({ nodeId: node.id, type: "form" as const })),
  ] satisfies UrlTrigger[];
}

export async function listTriggers(workflowId: string) {
  return db
    .select({
      nodeId: workflowTrigger.nodeId,
      token: workflowTrigger.token,
      type: workflowTrigger.type,
    })
    .from(workflowTrigger)
    .where(eq(workflowTrigger.workflowId, workflowId));
}

export async function ensureTriggers(workflowId: string, graph: WorkflowGraph) {
  const urlTriggers = urlTriggersOf(graph);
  const existing = await listTriggers(workflowId);
  const existingNodeIds = new Set(existing.map((trigger) => trigger.nodeId));
  const missing = urlTriggers.filter((trigger) => !existingNodeIds.has(trigger.nodeId));
  if (missing.length === 0) return existing;
  await db
    .insert(workflowTrigger)
    .values(
      missing.map((trigger) => ({
        id: uuidv7(),
        workflowId,
        nodeId: trigger.nodeId,
        type: trigger.type,
        token: randomToken(),
      })),
    )
    .onConflictDoNothing();
  return listTriggers(workflowId);
}

export async function pruneTriggers(workflowId: string, graph: WorkflowGraph) {
  const nodeIds = urlTriggersOf(graph).map((trigger) => trigger.nodeId);
  await db
    .delete(workflowTrigger)
    .where(
      and(
        eq(workflowTrigger.workflowId, workflowId),
        isNull(workflowTrigger.activation),
        nodeIds.length > 0 ? notInArray(workflowTrigger.nodeId, nodeIds) : undefined,
      ),
    );
}
