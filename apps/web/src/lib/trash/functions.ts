import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireUser } from "~/lib/auth/session";

import * as service from "./service";

const projectIdInput = z.object({ projectId: z.string() });
const workflowIdInput = z.object({ workflowId: z.string() });

export const listTrash = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return service.listTrash(user.id);
});

export const restoreProject = createServerFn({ method: "POST" })
  .validator(projectIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.restoreProject(user.id, data.projectId);
  });

export const restoreWorkflow = createServerFn({ method: "POST" })
  .validator(workflowIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.restoreWorkflow(user.id, data.workflowId);
  });

export const purgeProject = createServerFn({ method: "POST" })
  .validator(projectIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.purgeProject(user.id, data.projectId);
  });

export const purgeWorkflow = createServerFn({ method: "POST" })
  .validator(workflowIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.purgeWorkflow(user.id, data.workflowId);
  });
