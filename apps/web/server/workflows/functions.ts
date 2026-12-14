import { defineHandler } from "hamur/server";

import { requireUser } from "../auth/session";
import {
  createWorkflowInput,
  listWorkflowsInput,
  renameWorkflowInput,
  saveDraftInput,
  setWorkflowActiveInput,
  workflowIdInput,
} from "./schemas";
import * as service from "./service";

export const listWorkflows = defineHandler({
  method: "GET",
  input: listWorkflowsInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.listWorkflows(user.id, data.projectSlug);
  },
});

export const createWorkflow = defineHandler({
  input: createWorkflowInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.createWorkflow(user.id, data);
  },
});

export const getWorkflow = defineHandler({
  method: "GET",
  input: workflowIdInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.getWorkflow(user.id, data.workflowId);
  },
});

export const saveDraft = defineHandler({
  input: saveDraftInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.saveDraft(user.id, data);
  },
});

export const renameWorkflow = defineHandler({
  input: renameWorkflowInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.renameWorkflow(user.id, data.workflowId, data.name);
  },
});

export const publishWorkflow = defineHandler({
  input: workflowIdInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.publishWorkflow(user.id, data.workflowId);
  },
});

export const setWorkflowActive = defineHandler({
  input: setWorkflowActiveInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.setWorkflowActive(user.id, data.workflowId, data.isActive);
  },
});

export const trashWorkflow = defineHandler({
  input: workflowIdInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.trashWorkflow(user.id, data.workflowId);
  },
});
