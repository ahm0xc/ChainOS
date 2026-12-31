import { z } from "zod";

import { usageStateFor } from "~/lib/billing/state";
import { defineTool } from "~/lib/mcp/define-tool";
import { getOverview } from "~/lib/overview/service";
import { patchSettingsInput } from "~/lib/settings/schemas";
import { getAccountSettings, patchSettings } from "~/lib/settings/service";
import * as trash from "~/lib/trash/service";

import { destructive, idempotent, readOnly } from "./shared";

export const accountTools = [
  defineTool({
    name: "get_overview",
    title: "Account overview",
    description:
      "Number of workflows, how many are on, and runs and failures in the last 24 hours.",
    scope: "chainos:read",
    input: z.object({}),
    annotations: readOnly,
    run: (context) => getOverview(context.userId),
  }),
  defineTool({
    name: "get_usage",
    title: "Get usage",
    description:
      "The plan and the runs counted this month, with run counts by status, trigger and day, runs per month, the busiest workflows and the average run time. enabled false means this install has no plans or limits, and no usage is tracked.",
    scope: "chainos:read",
    input: z.object({}),
    annotations: readOnly,
    run: (context) => usageStateFor(context.userId),
  }),
  defineTool({
    name: "get_settings",
    title: "Get settings",
    description:
      "Account-wide settings: how long runs are kept, runs kept per workflow, stored step data size in KB, when the trash is emptied, and failureEmails, whether the owner is emailed when a workflow started by a trigger fails. emailEnabled false means this server has no email provider, so no failure emails are sent whatever failureEmails says.",
    scope: "chainos:read",
    input: z.object({}),
    annotations: readOnly,
    run: (context) => getAccountSettings(context.userId),
  }),
  defineTool({
    name: "update_settings",
    title: "Update settings",
    description:
      "Change one or more account-wide settings, including failureEmails. Fields left out keep their value. Returns every setting after the change.",
    scope: "chainos:write",
    input: patchSettingsInput,
    annotations: idempotent,
    run: (context, args) => patchSettings(context.userId, args),
  }),
  defineTool({
    name: "list_trash",
    title: "List the trash",
    description: "Projects and workflows in the trash, with when they were trashed.",
    scope: "chainos:read",
    input: z.object({}),
    annotations: readOnly,
    run: (context) => trash.listTrash(context.userId),
  }),
  defineTool({
    name: "restore_project",
    title: "Restore a project",
    description:
      "Bring a project back from the trash. Its slug may change if another project took it.",
    scope: "chainos:write",
    input: z.object({ projectId: z.string().min(1) }),
    annotations: idempotent,
    run: (context, args) => trash.restoreProject(context.userId, args.projectId),
  }),
  defineTool({
    name: "restore_workflow",
    title: "Restore a workflow",
    description: "Bring a workflow back from the trash. It stays off until turned on again.",
    scope: "chainos:write",
    input: z.object({ workflowId: z.string().min(1) }),
    annotations: idempotent,
    run: async (context, args) => {
      await trash.restoreWorkflow(context.userId, args.workflowId);
      return { restored: true, workflowId: args.workflowId };
    },
  }),
  defineTool({
    name: "purge_project",
    title: "Delete a trashed project forever",
    description:
      "Delete a project that is in the trash for good, with its workflows, runs, secrets, installed plugins and stored values. This cannot be undone. It only works on a project already in the trash, so call trash_project first. Do it only when the user has asked for the project to be deleted permanently.",
    scope: "chainos:write",
    input: z.object({ projectId: z.string().min(1).describe("Project id from list_trash.") }),
    annotations: destructive,
    run: async (context, args) => {
      await trash.purgeProject(context.userId, args.projectId);
      return { deletedForever: true, projectId: args.projectId };
    },
  }),
  defineTool({
    name: "purge_workflow",
    title: "Delete a trashed workflow forever",
    description:
      "Delete a workflow that is in the trash for good, with its runs and versions. This cannot be undone. It only works on a workflow already in the trash, so call trash_workflow first. Do it only when the user has asked for the workflow to be deleted permanently.",
    scope: "chainos:write",
    input: z.object({ workflowId: z.string().min(1).describe("Workflow id from list_trash.") }),
    annotations: destructive,
    run: async (context, args) => {
      await trash.purgeWorkflow(context.userId, args.workflowId);
      return { deletedForever: true, workflowId: args.workflowId };
    },
  }),
];
