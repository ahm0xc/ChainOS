import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import * as nodeTest from "./node-test";
import {
  decideApprovalInput,
  listenForTestWebhookInput,
  listRunsInput,
  nodeSamplesInput,
  nodeTestScopeInput,
  replayRunInput,
  runIdInput,
  startRunInput,
  testNodeInput,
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

export const replayRun = createServerFn({ method: "POST" })
  .validator(replayRunInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.replayRun(user.id, data);
  });

export const stopRun = createServerFn({ method: "POST" })
  .validator(runIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.stopRun(user.id, data.runId);
  });

export const getRunWait = createServerFn({ method: "GET" })
  .validator(runIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.getRunWait(user.id, data.runId);
  });

export const resumeRun = createServerFn({ method: "POST" })
  .validator(runIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.resumeRunNow(user.id, data.runId);
  });

export const decideApproval = createServerFn({ method: "POST" })
  .validator(decideApprovalInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.decideApproval(user.id, data.runId, data);
  });

export const listenForTestWebhook = createServerFn({ method: "POST" })
  .validator(listenForTestWebhookInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.listenForTestWebhook(user.id, data.workflowId, data.nodeId);
  });

export const getNodeTestScope = createServerFn({ method: "GET" })
  .validator(nodeTestScopeInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return nodeTest.getNodeTestScope(user.id, data);
  });

export const testNode = createServerFn({ method: "POST" })
  .validator(testNodeInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return nodeTest.testNode(user.id, data);
  });
