import { executeWorkflow, refusedPausePayload } from "@repo/engine";
import type { JsonValue, ResumeInput } from "@repo/engine";
import { installedPluginIdsOf } from "@repo/engine/registry";
import { eq } from "drizzle-orm";

import { env } from "~/env";
import { deleteRunFiles } from "~/lib/binary-data/run-files";
import { decryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import { project, run, runStep, secret, userSettings, workflowSnapshot } from "~/lib/db/schema";
import type { RunError, RunStatus } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { resolveInstalledPlugins } from "~/lib/plugins/service";
import { toRunView } from "~/lib/runs/views";
import { defaultSettings } from "~/lib/settings/limits";

import { startErrorWorkflow } from "./error-workflow";
import { clearRunningNodes, publishRunEvent, setNodeRunning } from "./events";
import { trackFailureAlerts } from "./failure-alerts";
import { hasInlineFile, withExpiredFiles, withoutFileData } from "./file-data";
import { finishHeldRequest } from "./held-requests";
import { createHost } from "./host";
import type { RunContext } from "./host";
import { engineLimits } from "./limits";
import { cancelRun } from "./queue";
import { kickScheduler } from "./scheduler";
import { runnerState } from "./state";
import { createStepRecorder } from "./step-recorder";
import type { StepRecorder } from "./step-recorder";
import {
  deleteCheckpoint,
  deliverOutcome,
  encryptOutcome,
  loadResume,
  rootOf,
  runInfoOf,
  saveWait,
  wakeParent,
} from "./waits";
import type { ChildOutcome } from "./waits";

type RunRow = typeof run.$inferSelect;

const timeoutReason = "timeout";

function isStopped(signal: AbortSignal) {
  return signal.aborted && signal.reason !== timeoutReason;
}

function limitedPayload(input: JsonValue, limitBytes: number): { value: JsonValue; bytes: number } {
  const value = withoutFileData(input);
  const serialized = Buffer.from(JSON.stringify(value ?? null));
  if (serialized.byteLength <= limitBytes) return { value, bytes: serialized.byteLength };
  // Streaming mode leaves out a character that the limit cuts in half.
  const preview = new TextDecoder().decode(serialized.subarray(0, limitBytes), { stream: true });
  return { value: { truncated: true, preview }, bytes: limitBytes };
}

export function limitPayload(input: JsonValue, limitBytes: number): JsonValue {
  return limitedPayload(input, limitBytes).value;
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

async function finish(
  row: RunRow,
  status: RunStatus,
  error: RunError | null,
  outcome?: ChildOutcome,
  recorder?: StepRecorder,
  output: JsonValue = null,
) {
  const input = row.input ?? null;
  const ending = db
    .update(run)
    .set({
      status,
      error,
      finishedAt: new Date(),
      ...(outcome ? { outcomeEncrypted: encryptOutcome(outcome) } : {}),
      ...(hasInlineFile(input) ? { input: withExpiredFiles(input) } : {}),
    })
    .where(eq(run.id, row.id))
    .returning();
  const [saved] = recorder
    ? await recorder.saveWith(async (steps) =>
        steps.length > 0
          ? (await db.batch([db.insert(runStep).values(steps), ending]))[1]
          : await ending,
      )
    : await ending;
  if (saved) publishRunEvent(row.id, { type: "finished", run: toRunView(saved) });
  finishHeldRequest(row.id, status, output);
  if (status === "error" && saved) {
    await startErrorWorkflow(saved, error).catch((failure: unknown) => {
      console.error(`Could not start the error workflow for run ${row.id}`, failure);
    });
  }
  if (saved) {
    // Not awaited: a slow email provider must not hold up the run or the worker slot.
    void trackFailureAlerts(saved, status, error).catch((failure: unknown) => {
      console.error(`Could not update the failure alerts for run ${row.id}`, failure);
    });
  }
}

export type RunOutcome = {
  output: JsonValue;
  error: string | null;
  waiting?: boolean;
};

export async function executeRun(row: RunRow, parent?: RunContext): Promise<RunOutcome> {
  const outcome = await executeSegment(row, parent);
  // A run resumed from a pause has no caller in memory, so the run that called it is woken through the database.
  if (!parent && !outcome.waiting) {
    await wakeParent(row).catch((error: unknown) => {
      console.error(`Could not resume the run that called run ${row.id}`, error);
    });
  }
  return outcome;
}

async function executeSegment(row: RunRow, parent?: RunContext): Promise<RunOutcome> {
  const controller = new AbortController();
  const timeoutMs = env.RUN_TIMEOUT_MINUTES * 60_000;
  const deadline = Math.min(Date.now() + timeoutMs, parent?.deadline ?? Number.POSITIVE_INFINITY);
  const timer = setTimeout(() => controller.abort(timeoutReason), timeoutMs);
  const onParentAbort = () => controller.abort(parent?.signal.reason);
  if (parent?.signal.aborted) onParentAbort();
  parent?.signal.addEventListener("abort", onParentAbort, { once: true });
  // The part of the run before a pause may still be cleaning up, and a stop sent to it is meant for this part too.
  const earlier = runnerState.active.get(row.id);
  const wasStopped = earlier !== undefined && isStopped(earlier.signal);
  runnerState.active.set(row.id, controller);
  if (runnerState.stopping.delete(row.id) || wasStopped) controller.abort("canceled");

  let rootRunId = parent?.rootRunId ?? row.id;
  let waiting = false;
  const recorder = createStepRecorder(row.id);
  // A called workflow that ends after a pause has no caller in memory, so its result is kept for the caller to pick up.
  const kept = (outcome: ChildOutcome) => (!parent && row.parentRunId ? outcome : undefined);

  try {
    const origin = parent ? null : await rootOf(row);
    rootRunId = origin?.rootRunId ?? rootRunId;
    const context: RunContext = {
      row,
      rootRunId,
      depth: origin?.depth ?? (parent?.depth ?? -1) + 1,
      signal: controller.signal,
      deadline,
    };
    const [resumed, [source], secrets] = await Promise.all([
      loadResume(row.id),
      db
        .select({
          graph: workflowSnapshot.graph,
          timezone: project.timezone,
          stepPayloadLimitKb: userSettings.stepPayloadLimitKb,
        })
        .from(workflowSnapshot)
        .innerJoin(project, eq(project.id, row.projectId))
        .leftJoin(userSettings, eq(userSettings.userId, project.ownerId))
        .where(eq(workflowSnapshot.id, row.snapshotId)),
      projectSecrets(row.projectId),
    ]);
    const resume = resumed ?? undefined;
    if (!source) throw new Error("The copy of the workflow this run was started from is missing.");

    const payloadLimit = (source.stepPayloadLimitKb ?? defaultSettings.stepPayloadLimitKb) * 1024;
    const installedPlugins = await resolveInstalledPlugins(
      row.projectId,
      installedPluginIdsOf(source.graph),
    );

    const runEngine = (from: ResumeInput | undefined) =>
      executeWorkflow({
        graph: source.graph,
        triggerNodeId: row.triggerNodeId,
        triggerPayload: row.input ?? null,
        secrets,
        installedPlugins,
        run: runInfoOf(row.id, resume?.links.turn),
        workflowId: row.workflowId,
        timezone: source.timezone ?? undefined,
        deadline,
        resume: from,
        host: createHost(context, executeRun),
        limits: engineLimits(),
        signal: controller.signal,
        onNodeStart: (nodeId) => setNodeRunning(row.id, nodeId, true),
        onNodeEnd: (nodeId) => setNodeRunning(row.id, nodeId, false),
        onStep: (step) => {
          const input = limitedPayload(step.input, payloadLimit);
          const output = limitedPayload(step.output, payloadLimit);
          return recorder.record(
            {
              id: uuidv7(),
              runId: row.id,
              nodeId: step.nodeId,
              seq: step.seq,
              status: step.status,
              input: input.value,
              output: output.value,
              error: step.error,
              startedAt: new Date(step.startedAt),
              finishedAt: new Date(step.finishedAt),
              approval: step.approval ?? null,
              attempts: step.attempts ?? null,
            },
            input.bytes + output.bytes,
          );
        },
      });

    let result = await runEngine(resume);
    while (result.status === "waiting") {
      await recorder.save();
      const paused = await saveWait(row, result.journal, result.wait, resume?.links);
      // A node that could not pause for its next try fails on its own, so its On error still applies.
      if ("error" in paused && result.wait.request.kind === "retry") {
        result = await runEngine({
          journal: result.journal,
          wait: result.wait,
          payload: refusedPausePayload(paused.error),
        });
        continue;
      }
      clearTimeout(timer);
      if ("error" in paused) {
        await deleteCheckpoint(row.id);
        const outcome = { output: result.output, error: paused.error };
        await finish(
          row,
          "error",
          { message: paused.error, nodeId: result.wait.nodeId },
          kept(outcome),
        );
        return outcome;
      }
      waiting = true;
      kickScheduler();
      if (result.wait.request.kind === "workflow") {
        await deliverOutcome(row.id, result.wait.request.runId);
      }
      return { output: result.output, error: null, waiting: true };
    }
    if (resume) await deleteCheckpoint(row.id);

    if (result.status === "canceled" && controller.signal.reason === timeoutReason) {
      const minutes = env.RUN_TIMEOUT_MINUTES;
      const message = `The run took longer than ${minutes} ${minutes === 1 ? "minute" : "minutes"} and was stopped.`;
      const outcome = { output: result.output, error: message };
      await finish(row, "error", { message, nodeId: null }, kept(outcome), recorder);
      return outcome;
    }
    const outcome = {
      output: result.output,
      error:
        result.status === "success" ? null : (result.error?.message ?? "The run was canceled."),
    };
    await finish(row, result.status, result.error, kept(outcome), recorder, result.output);
    return outcome;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const outcome = { output: null, error: message };
    await recorder.save().catch(() => undefined);
    await finish(row, "error", { message, nodeId: null }, kept(outcome)).catch(() => undefined);
    await deleteCheckpoint(row.id).catch(() => undefined);
    return outcome;
  } finally {
    clearTimeout(timer);
    recorder.close();
    parent?.signal.removeEventListener("abort", onParentAbort);
    // A paused run can already be going again by now, and then these belong to its next part.
    if (runnerState.active.get(row.id) === controller) {
      runnerState.active.delete(row.id);
      clearRunningNodes(row.id);
    }
    // A stop that arrived while the pause was being saved would otherwise be lost.
    if (waiting && (isStopped(controller.signal) || parent?.signal.aborted)) {
      await cancelRun(row.id);
    }
    if (rootRunId === row.id && !waiting) {
      await deleteRunFiles({ projectId: row.projectId, runId: row.id }).catch((error: unknown) => {
        console.error(`Could not delete the files of run ${row.id}`, error);
      });
    }
  }
}
