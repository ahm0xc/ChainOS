import { workflowGraphSchema } from "@repo/engine/graph";
import { z } from "zod";

import { env } from "~/env";
import { allowedProjectIds, projectFor, workflowFor } from "~/lib/api/context";
import type { ApiContext } from "~/lib/api/context";
import { defineEndpoint } from "~/lib/api/define-endpoint";
import { apiError } from "~/lib/api/errors";
import { toTimestamp, workflowSchema, workflowSummarySchema } from "~/lib/api/schemas";
import { issuesOf, triggerUrls } from "~/lib/mcp/tools/workflows";
import { listProjects } from "~/lib/projects/service";
import { liveSchedulesOf } from "~/lib/runner/schedules";
import { workflowNameSchema } from "~/lib/workflows/schemas";
import * as workflows from "~/lib/workflows/service";

const origin = new URL(env.BETTER_AUTH_URL).origin;

const workflowParams = z.object({ workflowId: z.string().describe("Workflow id.") });

const workflowResponse = z.object({ workflow: workflowSchema });

async function workflowView(context: ApiContext, workflowId: string) {
  const found = await workflows.getWorkflow(context.userId, workflowId);
  return {
    workflow: {
      id: found.id,
      name: found.name,
      isActive: found.isActive,
      project: found.project,
      revision: found.draftRevision,
      published: found.published
        ? {
            version: found.published.version,
            hasUnpublishedChanges: found.published.hash !== found.draftHash,
          }
        : null,
      errorWorkflowId: found.errorWorkflowId,
      graph: found.draftGraph,
      issues: issuesOf(found.draftGraph),
      ...triggerUrls(found.triggers),
      schedules: await liveSchedulesOf(found.id),
      editorUrl: `${origin}/p/${found.project.slug}/${found.id}`,
    },
  };
}

async function allowedSlugs(context: ApiContext) {
  const allowed = allowedProjectIds(context);
  if (!allowed) return null;
  const projects = await listProjects(context.userId);
  return new Set(
    projects.filter((project) => allowed.includes(project.id)).map((project) => project.slug),
  );
}

export const workflowEndpoints = [
  defineEndpoint({
    method: "GET",
    path: "/workflows",
    operationId: "listWorkflows",
    tag: "Workflows",
    summary: "List workflows",
    description: "Workflows this key can use, most recently changed first, without their graphs.",
    scope: "chainos:read",
    query: z.object({
      project: z.string().optional().describe("Only this project. A project id or slug."),
    }),
    response: z.object({ workflows: z.array(workflowSummarySchema) }),
    run: async (context, { query }) => {
      const slug = query.project ? (await projectFor(context, query.project)).slug : undefined;
      const [rows, slugs] = await Promise.all([
        workflows.listWorkflows(context.userId, slug),
        slug ? null : allowedSlugs(context),
      ]);
      return {
        workflows: rows
          .filter((row) => !slugs || slugs.has(row.projectSlug))
          .map((row) => ({
            id: row.id,
            name: row.name,
            isActive: row.isActive,
            isPublished: row.isPublished,
            hasUnpublishedChanges: row.hasUnpublishedChanges,
            updatedAt: toTimestamp(row.updatedAt),
            project: { slug: row.projectSlug, name: row.projectName },
            lastRun:
              row.lastRunStatus && row.lastRunAt !== null
                ? { status: row.lastRunStatus, createdAt: toTimestamp(row.lastRunAt) }
                : null,
          })),
      };
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/workflows",
    operationId: "createWorkflow",
    tag: "Workflows",
    summary: "Create a workflow",
    description:
      "Create a workflow in a project, with a graph if you send one. It starts as an unpublished draft that is off. Problems in the graph come back in issues.",
    scope: "chainos:write",
    body: z.object({
      project: z.string().min(1).describe("Project id or slug."),
      name: workflowNameSchema.optional(),
      graph: workflowGraphSchema.optional(),
    }),
    status: 201,
    response: workflowResponse,
    run: async (context, { body }) => {
      const found = await projectFor(context, body.project);
      const created = await workflows.createWorkflow(context.userId, {
        projectId: found.id,
        name: body.name,
        graph: body.graph,
      });
      return workflowView(context, created.id);
    },
  }),
  defineEndpoint({
    method: "GET",
    path: "/workflows/{workflowId}",
    operationId: "getWorkflow",
    tag: "Workflows",
    summary: "Get a workflow",
    description:
      "A workflow with its draft graph, revision, published version, issues, webhook and form URLs and armed schedules.",
    scope: "chainos:read",
    params: workflowParams,
    response: workflowResponse,
    run: async (context, { params }) => {
      await workflowFor(context, params.workflowId);
      return workflowView(context, params.workflowId);
    },
  }),
  defineEndpoint({
    method: "PATCH",
    path: "/workflows/{workflowId}",
    operationId: "updateWorkflow",
    tag: "Workflows",
    summary: "Update a workflow",
    description:
      "Change the name, the error workflow or the draft graph. Send only what changes. A graph replaces the whole draft and needs the revision you last read; if the workflow changed since, the answer is 409 and nothing is saved. The change is a draft until the workflow is published.",
    scope: "chainos:write",
    params: workflowParams,
    body: z
      .object({
        name: workflowNameSchema.optional(),
        errorWorkflowId: z
          .string()
          .nullable()
          .optional()
          .describe("The workflow that runs when this one fails, or null for none."),
        graph: workflowGraphSchema.optional(),
        revision: z
          .number()
          .int()
          .optional()
          .describe("The revision the graph was based on. Required with graph."),
      })
      .refine((body) => body.graph === undefined || body.revision !== undefined, {
        path: ["revision"],
        message: "Send the revision you read together with graph.",
      }),
    response: workflowResponse,
    run: async (context, { params, body }) => {
      const found = await workflowFor(context, params.workflowId);
      if (typeof body.errorWorkflowId === "string") {
        const target = await workflowFor(context, body.errorWorkflowId).catch(() => null);
        if (target?.project.id !== found.project.id) {
          throw apiError(422, "unprocessable", "Pick an error workflow from the same project.");
        }
      }
      if (body.graph && body.revision !== undefined) {
        if (body.revision !== found.workflow.draftRevision) {
          throw apiError(
            409,
            "conflict",
            `The workflow changed since revision ${body.revision}. It is now at revision ${found.workflow.draftRevision}. Read it again and reapply your change.`,
          );
        }
        await workflows.saveDraft(context.userId, {
          workflowId: params.workflowId,
          revision: body.revision,
          graph: body.graph,
        });
      }
      if (body.name !== undefined) {
        await workflows.renameWorkflow(context.userId, params.workflowId, body.name);
      }
      if (body.errorWorkflowId !== undefined) {
        await workflows.setErrorWorkflow(context.userId, params.workflowId, body.errorWorkflowId);
      }
      return workflowView(context, params.workflowId);
    },
  }),
  defineEndpoint({
    method: "DELETE",
    path: "/workflows/{workflowId}",
    operationId: "trashWorkflow",
    tag: "Workflows",
    summary: "Move a workflow to the trash",
    description:
      "Turns the workflow off and moves it to the trash. It can be restored in the app until the trash is emptied.",
    scope: "chainos:write",
    params: workflowParams,
    response: z.object({ id: z.string(), trashed: z.literal(true) }),
    run: async (context, { params }) => {
      await workflowFor(context, params.workflowId);
      await workflows.trashWorkflow(context.userId, params.workflowId);
      return { id: params.workflowId, trashed: true };
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/workflows/{workflowId}/duplicate",
    operationId: "duplicateWorkflow",
    tag: "Workflows",
    summary: "Duplicate a workflow",
    description:
      "Copy the draft into a new workflow in the same project. The copy is an unpublished draft that is off, with its own webhook and form URLs.",
    scope: "chainos:write",
    params: workflowParams,
    status: 201,
    response: workflowResponse,
    run: async (context, { params }) => {
      await workflowFor(context, params.workflowId);
      const created = await workflows.duplicateWorkflow(context.userId, params.workflowId);
      return workflowView(context, created.id);
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/workflows/{workflowId}/publish",
    operationId: "publishWorkflow",
    tag: "Workflows",
    summary: "Publish a workflow",
    description:
      "Publish the current draft as a new version. Webhooks, schedules and poll triggers use the published version once the workflow is on. Refused while the draft has an issue that blocks publishing.",
    scope: "chainos:run",
    params: workflowParams,
    response: workflowResponse,
    run: async (context, { params }) => {
      await workflowFor(context, params.workflowId);
      await workflows.publishWorkflow(context.userId, params.workflowId);
      return workflowView(context, params.workflowId);
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/workflows/{workflowId}/activate",
    operationId: "activateWorkflow",
    tag: "Workflows",
    summary: "Turn a workflow on",
    description:
      "Turn a published workflow on, so its webhooks, schedules and poll triggers start runs.",
    scope: "chainos:run",
    params: workflowParams,
    response: workflowResponse,
    run: async (context, { params }) => {
      await workflowFor(context, params.workflowId);
      await workflows.setWorkflowActive(context.userId, params.workflowId, true);
      return workflowView(context, params.workflowId);
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/workflows/{workflowId}/deactivate",
    operationId: "deactivateWorkflow",
    tag: "Workflows",
    summary: "Turn a workflow off",
    description:
      "Turn a workflow off. Its triggers stop starting runs. Runs in progress finish, and a run can still be started by hand or over the API.",
    scope: "chainos:run",
    params: workflowParams,
    response: workflowResponse,
    run: async (context, { params }) => {
      await workflowFor(context, params.workflowId);
      await workflows.setWorkflowActive(context.userId, params.workflowId, false);
      return workflowView(context, params.workflowId);
    },
  }),
];
