import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import {
  listenForTestWebhookInput,
  listRunsInput,
  nodeSamplesInput,
  runIdInput,
  startRunInput,
} from "./schemas";
import * as service from "./service";

export const listRuns = createServerFn({ method: "GET" })
  .validator(listRunsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.listRuns(user.id, data);
  });

export const getRun = createServerFn({ method: "GET" })
  .validator(runIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.getRun(user.id, data.runId);
  });

export const getNodeSamples = createServerFn({ method: "GET" })
  .validator(nodeSamplesInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.getNodeSamples(user.id, data.workflowId);
  });

export const startRun = createServerFn({ method: "POST" })
  .validator(startRunInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.startRun(user.id, data);
  });

export const stopRun = createServerFn({ method: "POST" })
  .validator(runIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.stopRun(user.id, data.runId);
  });

export const listenForTestWebhook = createServerFn({ method: "POST" })
  .validator(listenForTestWebhookInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.listenForTestWebhook(user.id, data.workflowId, data.nodeId);
  });
