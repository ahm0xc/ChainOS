import { z } from "zod";

import { resolveProject } from "~/lib/mcp/context";
import { defineTool } from "~/lib/mcp/define-tool";
import { projectNameSchema, projectSlugSchema, timeZoneSchema } from "~/lib/projects/schemas";
import * as projects from "~/lib/projects/service";
import { listSecrets } from "~/lib/secrets/service";
import { listWorkflows } from "~/lib/workflows/service";

import { additive, destructive, idempotent, projectRef, readOnly } from "./shared";

export const projectTools = [
  defineTool({
    name: "list_projects",
    title: "List projects",
    description:
      "List every project in the account with its id, slug, time zone and number of workflows. Most other tools take a project id or slug from here.",
    scope: "chainos:read",
    input: z.object({}),
    annotations: readOnly,
    run: async (context) => {
      const found = await projects.listProjects(context.userId);
      return {
        projects: found.map((project) => ({ ...project, timezone: projects.timeZoneOf(project) })),
      };
    },
  }),
  defineTool({
    name: "get_project",
    title: "Get a project",
    description: "Get one project with its workflows and the names of its secrets.",
    scope: "chainos:read",
    input: z.object({ project: projectRef }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const [workflows, secrets] = await Promise.all([
        listWorkflows(context.userId, found.slug),
        listSecrets(context.userId, found.id),
      ]);
      return {
        project: {
          id: found.id,
          name: found.name,
          slug: found.slug,
          timezone: projects.timeZoneOf(found),
        },
        workflows,
        secretNames: secrets.map((secret) => secret.name),
      };
    },
  }),
  defineTool({
    name: "create_project",
    title: "Create a project",
    description:
      "Create a project. Its slug is made from the name. timezone is the IANA time zone new Schedule Trigger and Date & Time nodes start with, and the one today() and dates written without a zone are read in. Left out, it is UTC until the owner opens the app, which sets it to their own.",
    scope: "chainos:write",
    input: z.object({ name: projectNameSchema, timezone: timeZoneSchema.optional() }),
    annotations: additive,
    run: (context, args) => projects.createProject(context.userId, args),
  }),
  defineTool({
    name: "update_project",
    title: "Update a project",
    description:
      "Change a project name, its slug (the address used in links) or its time zone. Changing the time zone does not move schedules that already exist, because each Schedule Trigger keeps its own.",
    scope: "chainos:write",
    input: z.object({
      project: projectRef,
      name: projectNameSchema.optional(),
      slug: projectSlugSchema.optional(),
      timezone: timeZoneSchema.optional(),
    }),
    annotations: idempotent,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      return projects.updateProject(context.userId, {
        projectId: found.id,
        name: args.name ?? found.name,
        slug: args.slug ?? found.slug,
        timezone: args.timezone ?? projects.timeZoneOf(found),
      });
    },
  }),
  defineTool({
    name: "trash_project",
    title: "Move a project to the trash",
    description:
      "Move a project and its workflows to the trash and turn its workflows off. It can be restored with restore_project until the trash is emptied.",
    scope: "chainos:write",
    input: z.object({ project: projectRef }),
    annotations: destructive,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      await projects.trashProject(context.userId, found.id);
      return { trashed: true, projectId: found.id };
    },
  }),
];
