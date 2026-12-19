import { executeWorkflow, isFileValue, isInlineFile } from "@repo/engine";
import type { JsonValue } from "@repo/engine";
import { installedPluginIdsOf } from "@repo/engine/registry";
import { eq } from "drizzle-orm";

import { env } from "~/env";
import { deleteRunFiles } from "~/lib/binary-data/run-files";
import { decryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import { project, run, runStep, secret, workflowSnapshot } from "~/lib/db/schema";
import type { RunError, RunStatus } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { resolveInstalledPlugins } from "~/lib/plugins/service";
import { toRunView, toStepView } from "~/lib/runs/views";
import { settingsOf } from "~/lib/settings/queries";

import { clearRunningNodes, publishRunEvent, setNodeRunning } from "./events";
import { finishHeldRequest } from "./held-requests";
import { createHost } from "./host";
import type { RunContext } from "./host";
import { engineLimits } from "./limits";
import { runnerState } from "./state";

type RunRow = typeof run.$inferSelect;

const timeoutReason = "timeout";

function withoutFileData(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(withoutFileData);
  if (typeof value !== "object" || value === null) return value;
  if (isFileValue(value)) {
    return isInlineFile(value)
      ? { ...value, base64: `[${value.size} bytes of file data are not recorded]` }
      : value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, withoutFileData(inner)]),
  );
}

export function limitPayload(input: JsonValue, limitBytes: number): JsonValue {
  const value = withoutFileData(input);
  const serialized = JSON.stringify(value ?? null);
  if (serialized.length <= limitBytes) return value;
  return { truncated: true, preview: serialized.slice(0, limitBytes) };
}

export async function projectSecrets(projectId: string) {
  const rows = await db
    .select({ name: secret.name, valueEncrypted: secret.valueEncrypted })
    .from(secret)
    .where(eq(secret.projectId, projectId));
  const secrets: Record<string, string> = {};
  for (const row of rows) {
    try {
      secrets[row.name] = decryptSecret(row.valueEncrypted);
    } catch {
      throw new Error(
        `The secret ${row.name} could not be read. Save it again in project settings.`,
      );
    }
  }
  return secrets;
}

async function finish(row: RunRow, status: RunStatus, error: RunError | null) {
  const [saved] = await db
    .update(run)
    .set({ status, error, finishedAt: new Date() })
    .where(eq(run.id, row.id))
    .returning();
  if (saved) publishRunEvent(row.id, { type: "finished", run: toRunView(saved) });
  finishHeldRequest(row.id, status);
}

export async function executeRun(
  row: RunRow,
  parent?: RunContext,
): Promise<{ output: JsonValue; error: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(timeoutReason), env.RUN_TIMEOUT_MINUTES * 60_000);
  const onParentAbort = () => controller.abort(parent?.signal.reason);
  if (parent?.signal.aborted) onParentAbort();
  parent?.signal.addEventListener("abort", onParentAbort, { once: true });
  runnerState.active.set(row.id, controller);

  const context: RunContext = {
    row,
    rootRunId: parent?.rootRunId ?? row.id,
    depth: (parent?.depth ?? -1) + 1,
    signal: controller.signal,
  };

  try {
    const [source] = await db
      .select({ graph: workflowSnapshot.graph, ownerId: project.ownerId })
      .from(workflowSnapshot)
      .innerJoin(project, eq(project.id, row.projectId))
      .where(eq(workflowSnapshot.id, row.snapshotId));
    if (!source) throw new Error("The copy of the workflow this run was started from is missing.");

    const payloadLimit = (await settingsOf(source.ownerId)).stepPayloadLimitKb * 1024;
    const secrets = await projectSecrets(row.projectId);
    const installedPlugins = await resolveInstalledPlugins(
      row.projectId,
      installedPluginIdsOf(source.graph),
    );

    const result = await executeWorkflow({
      graph: source.graph,
      triggerNodeId: row.triggerNodeId,
      triggerPayload: row.input ?? null,
      secrets,
      installedPlugins,
      host: createHost(context, executeRun),
      limits: engineLimits(),
      signal: controller.signal,
      onNodeStart: (nodeId) => setNodeRunning(row.id, nodeId, true),
      onNodeEnd: (nodeId) => setNodeRunning(row.id, nodeId, false),
      onStep: async (step) => {
        const [saved] = await db
          .insert(runStep)
          .values({
            id: uuidv7(),
            runId: row.id,
            nodeId: step.nodeId,
            seq: step.seq,
            status: step.status,
            input: limitPayload(step.input, payloadLimit),
            output: limitPayload(step.output, payloadLimit),
            error: step.error,
            startedAt: new Date(step.startedAt),
            finishedAt: new Date(step.finishedAt),
          })
          .returning();
        if (saved) publishRunEvent(row.id, { type: "step", step: toStepView(saved) });
      },
    });

    if (result.status === "canceled" && controller.signal.reason === timeoutReason) {
      const minutes = env.RUN_TIMEOUT_MINUTES;
      const message = `The run took longer than ${minutes} ${minutes === 1 ? "minute" : "minutes"} and was stopped.`;
      await finish(row, "error", { message, nodeId: null });
      return { output: result.output, error: message };
    }
    await finish(row, result.status, result.error);
    return {
      output: result.output,
      error:
        result.status === "success" ? null : (result.error?.message ?? "The run was canceled."),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finish(row, "error", { message, nodeId: null }).catch(() => undefined);
    return { output: null, error: message };
  } finally {
    clearTimeout(timer);
    parent?.signal.removeEventListener("abort", onParentAbort);
    runnerState.active.delete(row.id);
    clearRunningNodes(row.id);
    if (!parent) {
      await deleteRunFiles({ projectId: row.projectId, runId: row.id }).catch((error: unknown) => {
        console.error(`Could not delete the files of run ${row.id}`, error);
      });
    }
  }
}
