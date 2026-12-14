import { defineHandler } from "hamur/server";
import { z } from "zod";

import { requireUser } from "../auth/session";
import * as service from "./service";

const projectIdInput = z.object({ projectId: z.string() });
const workflowIdInput = z.object({ workflowId: z.string() });

export const listTrash = defineHandler({
  method: "GET",
  handler: async () => {
    const user = await requireUser();
    return service.listTrash(user.id);
  },
});

export const restoreProject = defineHandler({
  input: projectIdInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.restoreProject(user.id, data.projectId);
  },
});

export const restoreWorkflow = defineHandler({
  input: workflowIdInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.restoreWorkflow(user.id, data.workflowId);
  },
});

export const purgeProject = defineHandler({
  input: projectIdInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.purgeProject(user.id, data.projectId);
  },
});

export const purgeWorkflow = defineHandler({
  input: workflowIdInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.purgeWorkflow(user.id, data.workflowId);
  },
});
