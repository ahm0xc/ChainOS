import type { WorkflowGraph } from "@repo/engine/graph";
import { installedPluginField, nodeOf } from "@repo/engine/registry";
import { validateGraph } from "@repo/engine/validate";
import { and, desc, eq, isNull, max, ne, sql } from "drizzle-orm";

import { ownedProject, ownedProjectBySlug, ownedWorkflow } from "~/lib/access";
import { activateWorkflow } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import { installedPlugin, project, run, secret, workflow, workflowSnapshot } from "~/lib/db/schema";
import type { RunStatus } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { installedPluginOptionsOf } from "~/lib/plugins/service";
import { hasErrorTrigger } from "~/lib/runner/error-workflow";
import { syncPluginWebhooks } from "~/lib/runner/plugin-webhooks";
import { syncSchedules } from "~/lib/runner/schedules";
import { graphHash, upsertSnapshot } from "~/lib/runner/snapshots";
import { isUnfinished } from "~/lib/runs/unfinished";

import type { CreateWorkflowInput, SaveDraftInput } from "./schemas";
import { ensureTriggers, listTriggers, pruneTriggers } from "./triggers";

export async function listWorkflows(userId: string, projectSlug?: string, limit?: number) {
  const scope = projectSlug ? await ownedProjectBySlug(userId, projectSlug) : null;
  const query = db
    .select({
      id: workflow.id,
      name: workflow.name,
      isActive: workflow.isActive,
      isPublished: sql<number>`${workflow.publishedSnapshotId} is not null`,
      changedDraft: sql<WorkflowGraph | null>`case
        when ${workflowSnapshot.id} is null or ${workflow.draftGraph} = ${workflowSnapshot.graph} then null
        else ${workflow.draftGraph}
      end`.mapWith(workflow.draftGraph),
      publishedHash: workflowSnapshot.hash,
      updatedAt: workflow.updatedAt,
      projectSlug: project.slug,
      projectName: project.name,
      lastRunStatus: run.status,
      lastRunAt: sql<number | null>`${run.createdAt}`,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .leftJoin(workflowSnapshot, eq(workflowSnapshot.id, workflow.publishedSnapshotId))
    .leftJoin(
      run,
      eq(
        run.id,
        sql`(select r.id from run r where r.workflow_id = ${workflow.id} order by r.id desc limit 1)`,
      ),
    )
    .where(
      and(
        eq(project.ownerId, userId),
        isNull(project.deletedAt),
        isNull(workflow.deletedAt),
        scope ? eq(project.id, scope.id) : undefined,
      ),
    )
    .orderBy(desc(workflow.updatedAt));
  const rows = await (limit ? query.limit(limit) : query);
  return rows.map(({ changedDraft, publishedHash, ...row }) => ({
    ...row,
    isPublished: Boolean(row.isPublished),
    hasUnpublishedChanges:
      publishedHash !== null && changedDraft !== null && graphHash(changedDraft) !== publishedHash,
    updatedAt: row.updatedAt.getTime(),
  }));
}

export async function createWorkflow(
  userId: string,
  input: CreateWorkflowInput & { graph?: WorkflowGraph },
) {
  const owner = await ownedProject(userId, input.projectId);
  const id = uuidv7();
  const graph = input.graph ?? { nodes: [], edges: [] };
  await db.insert(workflow).values({
    id,
    projectId: owner.id,
    name: input.name ?? "Untitled workflow",
    draftGraph: graph,
  });
  await ensureTriggers(id, graph);
  return { id, projectSlug: owner.slug };
}

export async function duplicateWorkflow(userId: string, workflowId: string) {
  const found = await ownedWorkflow(userId, workflowId);
  const id = uuidv7();
  const name = `${found.workflow.name} (copy)`;
  await db.insert(workflow).values({
    id,
    projectId: found.project.id,
    name,
    draftGraph: found.workflow.draftGraph,
  });
  await ensureTriggers(id, found.workflow.draftGraph);
  return { id, name, projectSlug: found.project.slug };
}

export async function getWorkflow(userId: string, workflowId: string) {
  const found = await ownedWorkflow(userId, workflowId);
  const [[published], secrets, siblings, triggers, installedPlugins] = await Promise.all([
    found.workflow.publishedSnapshotId
      ? db
          .select({
            snapshotId: workflowSnapshot.id,
            version: workflowSnapshot.version,
            hash: workflowSnapshot.hash,
          })
          .from(workflowSnapshot)
          .where(eq(workflowSnapshot.id, found.workflow.publishedSnapshotId))
      : [],
    db
      .select({ name: secret.name })
      .from(secret)
      .where(eq(secret.projectId, found.project.id))
      .orderBy(secret.name),
    db
      .select({
        id: workflow.id,
        name: workflow.name,
        hasErrorTrigger: hasErrorTrigger(workflow.draftGraph),
      })
      .from(workflow)
      .where(
        and(
          eq(workflow.projectId, found.project.id),
          isNull(workflow.deletedAt),
          ne(workflow.id, found.workflow.id),
        ),
      )
      .orderBy(workflow.name),
    ensureTriggers(found.workflow.id, found.workflow.draftGraph),
    installedPluginOptionsOf(found.project.id),
  ]);
  return {
    id: found.workflow.id,
    name: found.workflow.name,
    isActive: found.workflow.isActive,
    errorWorkflowId: found.workflow.errorWorkflowId,
    draftGraph: found.workflow.draftGraph,
    draftRevision: found.workflow.draftRevision,
    draftHash: graphHash(found.workflow.draftGraph),
    published: published ?? null,
    project: {
      id: found.project.id,
      slug: found.project.slug,
      name: found.project.name,
    },
    triggers,
    secretNames: secrets.map((row) => row.name),
    installedPlugins,
    workflows: siblings,
  };
}

export async function saveDraft(userId: string, input: SaveDraftInput) {
  const found = await ownedWorkflow(userId, input.workflowId);
  const saved = await db
    .update(workflow)
    .set({ draftGraph: input.graph, draftRevision: input.revision + 1 })
    .where(and(eq(workflow.id, found.workflow.id), eq(workflow.draftRevision, input.revision)))
    .returning({ revision: workflow.draftRevision });
  if (saved.length === 0) {
    throw new Error("This workflow was changed somewhere else. Reload to get the latest copy.");
  }
  return {
    revision: input.revision + 1,
    draftHash: graphHash(input.graph),
    triggers: await ensureTriggers(found.workflow.id, input.graph),
  };
}

export async function renameWorkflow(userId: string, workflowId: string, name: string) {
  const found = await ownedWorkflow(userId, workflowId);
  await db.update(workflow).set({ name }).where(eq(workflow.id, found.workflow.id));
  return { name };
}

export async function setErrorWorkflow(
  userId: string,
  workflowId: string,
  errorWorkflowId: string | null,
) {
  const found = await ownedWorkflow(userId, workflowId);
  if (errorWorkflowId !== null) {
    const [target] = await db
      .select({ id: workflow.id })
      .from(workflow)
      .where(
        and(
          eq(workflow.id, errorWorkflowId),
          eq(workflow.projectId, found.project.id),
          isNull(workflow.deletedAt),
        ),
      );
    if (!target) throw new Error("Pick a workflow from the same project.");
  }
  await db.update(workflow).set({ errorWorkflowId }).where(eq(workflow.id, found.workflow.id));
  return { errorWorkflowId };
}

export async function publishWorkflow(
  userId: string,
  workflowId: string,
  options?: {
    updateTemplate?: boolean;
    acknowledgeWarnings?: boolean;
    activateOnFirstPublish?: boolean;
  },
) {
  const found = await ownedWorkflow(userId, workflowId);
  const activating =
    options?.activateOnFirstPublish === true &&
    !found.workflow.publishedSnapshotId &&
    !found.workflow.isActive;
  const graph = found.workflow.draftGraph;
  const [issue] = validateGraph(graph);
  if (issue) throw new Error(issue.message);

  const snapshot = await upsertSnapshot(found.workflow.id, graph);
  let version = snapshot.version;
  if (version === null) {
    const [latest] = await db
      .select({ value: max(workflowSnapshot.version) })
      .from(workflowSnapshot)
      .where(eq(workflowSnapshot.workflowId, found.workflow.id));
    version = (latest?.value ?? 0) + 1;
    await db.update(workflowSnapshot).set({ version }).where(eq(workflowSnapshot.id, snapshot.id));
  }
  await db
    .update(workflow)
    .set({ publishedSnapshotId: snapshot.id })
    .where(eq(workflow.id, found.workflow.id));

  let isActive = found.workflow.isActive;
  let activationError: string | undefined;
  if (activating) {
    try {
      await activateWorkflow(found.project.ownerId, found.workflow.id);
      isActive = true;
    } catch (error) {
      activationError = activationMessage(error);
    }
  }
  await syncSchedules(found.workflow.id);
  try {
    await syncPluginWebhooks(found.workflow.id);
  } catch (error) {
    if (!activating || !isActive) throw error;
    isActive = false;
    activationError = activationMessage(error);
    await db.update(workflow).set({ isActive: false }).where(eq(workflow.id, found.workflow.id));
    await syncSchedules(found.workflow.id);
    await syncPluginWebhooks(found.workflow.id).catch(() => {});
  }
  await pruneTriggers(found.workflow.id, graph);

  let templateVersion: number | null = null;
  let templateError: string | undefined;
  if (options?.updateTemplate) {
    try {
      const { addTemplateVersionAfterPublish } = await import("~/lib/templates/service");
      templateVersion = await addTemplateVersionAfterPublish(
        userId,
        found.workflow.id,
        options.acknowledgeWarnings,
      );
    } catch (error) {
      templateError = error instanceof Error ? error.message : "Could not update the template.";
    }
  }

  return {
    snapshotId: snapshot.id,
    version,
    hash: snapshot.hash,
    triggers: await listTriggers(found.workflow.id),
    templateVersion,
    isActive,
    ...(templateError ? { templateError } : {}),
    ...(activationError ? { activationError } : {}),
  };
}

function activationMessage(error: unknown) {
  return error instanceof Error ? error.message : "Could not turn the workflow on.";
}

export async function setWorkflowActive(userId: string, workflowId: string, isActive: boolean) {
  const found = await ownedWorkflow(userId, workflowId);
  if (isActive && !found.workflow.publishedSnapshotId) {
    throw new Error("Publish the workflow before turning it on.");
  }
  if (isActive && !found.workflow.isActive) {
    await activateWorkflow(found.project.ownerId, found.workflow.id);
  } else {
    await db.update(workflow).set({ isActive }).where(eq(workflow.id, found.workflow.id));
  }
  await syncSchedules(found.workflow.id);
  try {
    await syncPluginWebhooks(found.workflow.id);
  } catch (error) {
    if (!isActive) throw error;
    await db.update(workflow).set({ isActive: false }).where(eq(workflow.id, found.workflow.id));
    await syncSchedules(found.workflow.id);
    await syncPluginWebhooks(found.workflow.id).catch(() => {});
    throw error;
  }
  return { isActive };
}

export async function trashWorkflow(userId: string, workflowId: string) {
  const found = await ownedWorkflow(userId, workflowId);
  await db
    .update(workflow)
    .set({ deletedAt: new Date(), isActive: false })
    .where(eq(workflow.id, found.workflow.id));
  await syncSchedules(found.workflow.id);
  await syncPluginWebhooks(found.workflow.id).catch(() => {});
}

async function graphForProject(graph: WorkflowGraph, from: string, to: string) {
  const sourceInstalls = await db
    .select()
    .from(installedPlugin)
    .where(eq(installedPlugin.projectId, from));
  const targetInstalls = await db
    .select()
    .from(installedPlugin)
    .where(eq(installedPlugin.projectId, to));
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    const definition = nodeOf(node.type);
    const installId = node.config[installedPluginField];
    if (definition?.install && typeof installId === "string" && installId) {
      const source = sourceInstalls.find((item) => item.id === installId);
      const match = source
        ? targetInstalls.find(
            (item) =>
              item.plugin === source.plugin &&
              item.type === source.type &&
              item.name === source.name,
          )
        : undefined;
      if (match?.id === installId) return node;
      changed = true;
      return { ...node, config: { ...node.config, [installedPluginField]: match?.id ?? "" } };
    }
    if (node.type === "run_workflow" && node.config.workflowId) {
      changed = true;
      return { ...node, config: { ...node.config, workflowId: "" } };
    }
    return node;
  });
  return { graph: { ...graph, nodes }, changed };
}

export async function moveWorkflow(userId: string, workflowId: string, projectId: string) {
  const found = await ownedWorkflow(userId, workflowId);
  const target = await ownedProject(userId, projectId);
  if (target.id === found.project.id) {
    throw new Error(`${found.workflow.name} is already in ${target.name}.`);
  }
  const [unfinished] = await db
    .select({ id: run.id })
    .from(run)
    .where(and(eq(run.workflowId, found.workflow.id), isUnfinished))
    .limit(1);
  if (unfinished) {
    throw new Error("This workflow has a run in progress. Wait for it to finish, then move it.");
  }

  await db.update(workflow).set({ isActive: false }).where(eq(workflow.id, found.workflow.id));
  await syncSchedules(found.workflow.id);
  await syncPluginWebhooks(found.workflow.id).catch(() => {});

  const draft = await graphForProject(found.workflow.draftGraph, found.project.id, target.id);
  await db.transaction(async (tx) => {
    await tx
      .update(workflow)
      .set({
        projectId: target.id,
        isActive: false,
        ...(draft.changed
          ? {
              draftGraph: draft.graph,
              draftRevision: found.workflow.draftRevision + 1,
              publishedSnapshotId: null,
            }
          : {}),
      })
      .where(eq(workflow.id, found.workflow.id));
    await tx.update(run).set({ projectId: target.id }).where(eq(run.workflowId, found.workflow.id));
  });
  await ensureTriggers(found.workflow.id, draft.graph);
  return { projectSlug: target.slug, projectName: target.name, needsPublish: draft.changed };
}
