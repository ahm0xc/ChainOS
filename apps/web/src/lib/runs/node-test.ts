import { runSingleNode } from "@repo/engine";
import type { EngineHost } from "@repo/engine";
import type { JsonValue } from "@repo/engine/graph";
import { installedPluginIdsOf } from "@repo/engine/registry";
import { and, desc, eq, inArray } from "drizzle-orm";

import { env } from "~/env";
import { ownedWorkflow } from "~/lib/access";
import { createRunFiles, deleteRunFiles } from "~/lib/binary-data/run-files";
import { db } from "~/lib/db";
import { run, runStep } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { resolveInstalledPlugins, saveRefreshedValues } from "~/lib/plugins/service";
import { limitPayload, projectSecrets } from "~/lib/runner/execute-run";
import { createProjectStorage } from "~/lib/runner/host";
import { engineLimits } from "~/lib/runner/limits";
import { runMysqlQuery } from "~/lib/runner/mysql";
import { runPostgresQuery } from "~/lib/runner/postgres";
import { flushSteps } from "~/lib/runner/step-recorder";
import { settingsOf } from "~/lib/settings/queries";

import { mockNodeTestScope, runNodeTestScope } from "./node-test-scope";
import type { NodeTestScopeResult } from "./node-test-scope";
import type { NodeTestScopeInput, TestNodeInput } from "./schemas";

export type TestNodeResult = {
  status: "success" | "error" | "canceled";
  input: JsonValue;
  output: JsonValue;
  handles: string[];
  error: string | null;
  warnings: string[];
  durationMs: number;
};

const maxTestMs = 2 * 60_000;
const maxTestsPerUser = 3;
const finishedStatuses = ["success", "error", "canceled"] as const;
const runningTests = new Map<string, number>();

function assertNodeInDraft(graph: { nodes: { id: string }[] }, nodeId: string) {
  if (!graph.nodes.some((node) => node.id === nodeId)) {
    throw new Error("This node is not in the workflow draft.");
  }
}

async function recordedRunOf(workflowId: string, runId: string | undefined) {
  const [found] = await db
    .select({ id: run.id, input: run.input })
    .from(run)
    .where(
      runId
        ? and(eq(run.id, runId), eq(run.workflowId, workflowId))
        : and(eq(run.workflowId, workflowId), inArray(run.status, [...finishedStatuses])),
    )
    .orderBy(desc(run.id))
    .limit(1);
  if (!found) {
    throw new Error(
      runId
        ? "That run was not found in this workflow."
        : "This workflow has no finished runs yet. Run it once, or test with example values.",
    );
  }
  await flushSteps(found.id);
  const steps = await db
    .select({
      nodeId: runStep.nodeId,
      seq: runStep.seq,
      status: runStep.status,
      input: runStep.input,
      output: runStep.output,
    })
    .from(runStep)
    .where(eq(runStep.runId, found.id))
    .orderBy(runStep.seq);
  return {
    input: found.input ?? null,
    steps: steps.map((step) => ({
      ...step,
      input: step.input ?? null,
      output: step.output ?? null,
    })),
  };
}

export async function getNodeTestScope(
  userId: string,
  input: NodeTestScopeInput,
): Promise<NodeTestScopeResult> {
  const found = await ownedWorkflow(userId, input.workflowId);
  const graph = found.workflow.draftGraph;
  assertNodeInDraft(graph, input.nodeId);
  if (input.from === "mock") return mockNodeTestScope(graph, input.nodeId);
  const recorded = await recordedRunOf(found.workflow.id, input.runId);
  return runNodeTestScope(graph, input.nodeId, recorded);
}

function testHost(projectId: string, runId: string): EngineHost {
  return {
    storage: createProjectStorage(projectId),
    postgres: runPostgresQuery,
    mysql: runMysqlQuery,
    files: createRunFiles({ projectId, runId }),
    async runWorkflow() {
      throw new Error(
        "A Run Workflow node cannot be tested on its own. Run the whole workflow instead.",
      );
    },
    respond() {},
    saveInstalledPlugin: (id, values, replaced) =>
      saveRefreshedValues(projectId, id, values, replaced),
  };
}

export async function testNode(userId: string, input: TestNodeInput): Promise<TestNodeResult> {
  const running = runningTests.get(userId) ?? 0;
  if (running >= maxTestsPerUser) {
    throw new Error(
      `You can test at most ${maxTestsPerUser} nodes at once. Wait for one to finish and try again.`,
    );
  }
  runningTests.set(userId, running + 1);
  const testRunId = uuidv7();
  let projectId: string | null = null;
  try {
    const found = await ownedWorkflow(userId, input.workflowId);
    projectId = found.project.id;
    const draft = found.workflow.draftGraph;
    assertNodeInDraft(draft, input.nodeId);
    const graph = input.config
      ? {
          ...draft,
          nodes: draft.nodes.map((node) =>
            node.id === input.nodeId ? { ...node, config: input.config! } : node,
          ),
        }
      : draft;

    const payloadLimit = (await settingsOf(found.project.ownerId)).stepPayloadLimitKb * 1024;
    const secrets = await projectSecrets(projectId);
    const installedPlugins = await resolveInstalledPlugins(projectId, installedPluginIdsOf(graph));

    const timeoutMs = Math.min(maxTestMs, env.RUN_TIMEOUT_MINUTES * 60_000);
    const signal = AbortSignal.timeout(timeoutMs);
    const result = await runSingleNode({
      graph,
      workflowId: found.workflow.id,
      timezone: found.project.timezone ?? undefined,
      deadline: Date.now() + timeoutMs,
      nodeId: input.nodeId,
      scope: input.scope,
      secrets,
      installedPlugins,
      host: testHost(projectId, testRunId),
      limits: engineLimits(),
      signal,
    });
    const timedOut = result.status === "canceled" && signal.aborted;
    const minutes = Math.round(timeoutMs / 60_000);
    return {
      status: timedOut ? "error" : result.status,
      input: limitPayload(result.input, payloadLimit),
      output: limitPayload(result.output, payloadLimit),
      handles: result.handles,
      error: timedOut
        ? `The test took longer than ${minutes} ${minutes === 1 ? "minute" : "minutes"} and was stopped.`
        : result.error,
      warnings: result.warnings,
      durationMs: result.finishedAt - result.startedAt,
    };
  } finally {
    const left = (runningTests.get(userId) ?? 1) - 1;
    if (left > 0) runningTests.set(userId, left);
    else runningTests.delete(userId);
    if (projectId) {
      await deleteRunFiles({ projectId, runId: testRunId }).catch((error: unknown) => {
        console.error(`Could not delete the files of node test ${testRunId}`, error);
      });
    }
  }
}
