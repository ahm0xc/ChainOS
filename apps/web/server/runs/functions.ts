import { defineHandler } from "hamur/server";

import { requireUser } from "../auth/session";
import { listenForTestWebhookInput, listRunsInput, runIdInput, startRunInput } from "./schemas";
import * as service from "./service";

export const listRuns = defineHandler({
  method: "GET",
  input: listRunsInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.listRuns(user.id, data);
  },
});

export const getRun = defineHandler({
  method: "GET",
  input: runIdInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.getRun(user.id, data.runId);
  },
});

export const startRun = defineHandler({
  input: startRunInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.startRun(user.id, data);
  },
});

export const stopRun = defineHandler({
  input: runIdInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.stopRun(user.id, data.runId);
  },
});

export const listenForTestWebhook = defineHandler({
  input: listenForTestWebhookInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.listenForTestWebhook(user.id, data.workflowId, data.nodeId);
  },
});
