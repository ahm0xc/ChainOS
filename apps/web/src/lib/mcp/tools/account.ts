import { z } from "zod";

import { defineTool } from "~/lib/mcp/define-tool";
import { getOverview } from "~/lib/overview/service";
import { patchSettingsInput } from "~/lib/settings/schemas";
import { getSettings, patchSettings } from "~/lib/settings/service";
import * as trash from "~/lib/trash/service";

import { idempotent, readOnly } from "./shared";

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
    name: "get_settings",
    title: "Get settings",
    description:
      "Account-wide limits: how long runs are kept, runs kept per workflow, stored step data size in KB, and when the trash is emptied.",
    scope: "chainos:read",
    input: z.object({}),
    annotations: readOnly,
    run: (context) => getSettings(context.userId),
  }),
  defineTool({
    name: "update_settings",
    title: "Update settings",
    description: "Change one or more account-wide limits. Fields left out keep their value.",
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
];
