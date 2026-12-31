import { z } from "zod";

import { allowedProjectIds, projectFor } from "~/lib/api/context";
import { defineEndpoint } from "~/lib/api/define-endpoint";
import { projectSchema, toTimestamp } from "~/lib/api/schemas";
import { expressionGuide, nodeTypeGuide } from "~/lib/mcp/node-guide";
import { installedPluginOptionsOf } from "~/lib/plugins/service";
import { listProjects, timeZoneOf } from "~/lib/projects/service";

export const projectEndpoints = [
  defineEndpoint({
    method: "GET",
    path: "/projects",
    operationId: "listProjects",
    tag: "Projects",
    summary: "List projects",
    description:
      "Every project this key can use, newest first. Other endpoints take a project id or slug from here.",
    scope: "chainos:read",
    response: z.object({ projects: z.array(projectSchema) }),
    run: async (context) => {
      const allowed = allowedProjectIds(context);
      const projects = await listProjects(context.userId);
      return {
        projects: projects
          .filter((project) => !allowed || allowed.includes(project.id))
          .map((project) => ({
            id: project.id,
            slug: project.slug,
            name: project.name,
            timezone: timeZoneOf(project),
            workflowCount: project.workflowCount,
            createdAt: toTimestamp(project.createdAt.getTime()),
          })),
      };
    },
  }),
  defineEndpoint({
    method: "GET",
    path: "/projects/{project}/node-types",
    operationId: "listNodeTypes",
    tag: "Projects",
    summary: "List node types",
    description:
      "Every node type a workflow in the project can use, with its fields, outputs and config JSON Schema, plus how {{ expressions }} work. A plugin node is listed only when its plugin is installed in the project. Read this before writing a graph.",
    scope: "chainos:read",
    params: z.object({ project: z.string().describe("Project id or slug.") }),
    response: z.object({
      expressions: z.string().describe("How expressions in node config work."),
      nodeTypes: z.array(
        z.looseObject({
          type: z.string().describe("The value for a node's type."),
          label: z.string(),
          description: z.string(),
          isTrigger: z.boolean(),
          configSchema: z
            .record(z.string(), z.unknown())
            .describe("JSON Schema of the node's config."),
        }),
      ),
    }),
    run: async (context, { params }) => {
      const found = await projectFor(context, params.project);
      const installedPlugins = await installedPluginOptionsOf(found.id);
      return { expressions: expressionGuide, nodeTypes: nodeTypeGuide(installedPlugins) };
    },
  }),
];
