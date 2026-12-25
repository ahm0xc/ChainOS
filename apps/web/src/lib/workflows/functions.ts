import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import {
  createWorkflowInput,
  listWorkflowsInput,
  moveWorkflowInput,
  renameWorkflowInput,
  setErrorWorkflowInput,
  publishWorkflowInput,
  saveDraftInput,
  setWorkflowActiveInput,
  workflowIdInput,
} from "./schemas";
import * as service from "./service";

export const listWorkflows = createServerFn({ method: "GET" })
  .validator(listWorkflowsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.listWorkflows(user.id, data.projectSlug);
  });

export const createWorkflow = createServerFn({ method: "POST" })
  .validator(createWorkflowInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.createWorkflow(user.id, data);
  });

export const getWorkflow = createServerFn({ method: "GET" })
  .validator(workflowIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.getWorkflow(user.id, data.workflowId);
  });

export const saveDraft = createServerFn({ method: "POST" })
  .validator(saveDraftInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.saveDraft(user.id, data);
  });

export const renameWorkflow = createServerFn({ method: "POST" })
  .validator(renameWorkflowInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.renameWorkflow(user.id, data.workflowId, data.name);
  });

export const setErrorWorkflow = createServerFn({ method: "POST" })
  .validator(setErrorWorkflowInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.setErrorWorkflow(user.id, data.workflowId, data.errorWorkflowId);
  });

export const publishWorkflow = createServerFn({ method: "POST" })
  .validator(publishWorkflowInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.publishWorkflow(user.id, data.workflowId, {
      updateTemplate: data.updateTemplate,
      acknowledgeWarnings: data.acknowledgeWarnings,
      activateOnFirstPublish: true,
    });
  });

export const setWorkflowActive = createServerFn({ method: "POST" })
  .validator(setWorkflowActiveInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.setWorkflowActive(user.id, data.workflowId, data.isActive);
  });

export const trashWorkflow = createServerFn({ method: "POST" })
  .validator(workflowIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.trashWorkflow(user.id, data.workflowId);
  });

export const moveWorkflow = createServerFn({ method: "POST" })
  .validator(moveWorkflowInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.moveWorkflow(user.id, data.workflowId, data.projectId);
  });

export const duplicateWorkflow = createServerFn({ method: "POST" })
  .validator(workflowIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.duplicateWorkflow(user.id, data.workflowId);
  });
