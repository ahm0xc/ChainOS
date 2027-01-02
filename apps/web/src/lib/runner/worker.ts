import { warmSandbox } from "@repo/engine";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { env } from "~/env";
import { billingEnabled, totalConcurrentRuns } from "~/lib/billing/config";
import { concurrentRunsSql } from "~/lib/billing/limits";
import { kickUsageEvents } from "~/lib/billing/usage-events";
import { checkBinaryData } from "~/lib/binary-data/run-files";
import { db } from "~/lib/db";
import { applyMigrations } from "~/lib/db/migrate";
import { run, runCheckpoint } from "~/lib/db/schema";
import { isUnfinished } from "~/lib/runs/unfinished";
import { toRunView } from "~/lib/runs/views";
import { startTemplateReviewSweep } from "~/lib/templates/review-sweep";

import { publishRunEvent } from "./events";
import { executeRun } from "./execute-run";
import { hasInlineFile, withExpiredFiles } from "./file-data";
import { engineLimits } from "./limits";
import { startMaintenance } from "./maintenance";
import { kickScheduler } from "./scheduler";
import { runnerState } from "./state";
import { wakeParent } from "./waits";

// A called workflow that ended just before the server stopped had no time to hand its result to its caller.
async function wakeCallersOfFinishedRuns() {
  const caller = alias(run, "caller");
  const stranded = await db
    .select({ id: run.id, parentRunId: run.parentRunId })
    .from(caller)
    .innerJoin(run, eq(run.parentRunId, caller.id))
    .where(
      and(sql`${caller.status} = 'waiting'`, inArray(run.status, ["success", "error", "canceled"])),
    );
  for (const row of stranded) {
    await wakeParent(row).catch((error: unknown) => {
      console.error(`Could not resume the run that called run ${row.id}`, error);
    });
  }
}

export async function recover() {
  const message = "The server restarted while this run was in progress.";
  const failed = await db
    .update(run)
    .set({ status: "error", error: { message, nodeId: null }, finishedAt: new Date() })
    .where(and(isUnfinished, eq(run.status, "running")))
    .returning({ id: run.id, input: run.input });
  for (const row of failed) {
    const input = row.input ?? null;
    if (!hasInlineFile(input)) continue;
    await db
      .update(run)
      .set({ input: withExpiredFiles(input) })
      .where(eq(run.id, row.id));
  }
  await db.delete(runCheckpoint).where(
    notInArray(
      runCheckpoint.runId,
      db
        .select({ id: run.id })
        .from(run)
        .where(sql`${run.status} in ('queued', 'waiting')`),
    ),
  );
  await wakeCallersOfFinishedRuns();
}

export const oldestQueued = sql`(
  select id from run
  where status in ('queued', 'running') and status = 'queued'
  order by id
  limit 1
)`;

// Child runs execute inside their parent's slot, so they are neither limited nor counted.
export const oldestQueuedWithRoom = sql`(
  select r.id from run r
  inner join project p on p.id = r.project_id
  left join billing_account b on b.user_id = p.owner_id
  where r.status in ('queued', 'running')
    and r.status = 'queued'
    and (
      r.parent_run_id is not null
      or (
        select count(*) from run running
        inner join project owned on owned.id = running.project_id
        where running.status in ('queued', 'running')
          and running.status = 'running'
          and running.parent_run_id is null
          and owned.owner_id = p.owner_id
      ) < ${concurrentRunsSql(sql`b.plan`)}
    )
  order by r.id
  limit 1
)`;

async function claim() {
  const [claimed] = await db
    .update(run)
    .set({ status: "running", startedAt: sql`coalesce(${run.startedAt}, ${Date.now()})` })
    .where(
      and(
        eq(run.status, "queued"),
        eq(run.id, billingEnabled ? oldestQueuedWithRoom : oldestQueued),
      ),
    )
    .returning();
  return claimed ?? null;
}

const maxConcurrentRuns = billingEnabled ? totalConcurrentRuns : env.MAX_CONCURRENT_RUNS;

async function pump() {
  if (runnerState.pumping) {
    runnerState.pumpAgain = true;
    return;
  }
  runnerState.pumping = true;
  try {
    await runnerState.ready;
    do {
      runnerState.pumpAgain = false;
      while (runnerState.running < maxConcurrentRuns) {
        const claimed = await claim();
        if (!claimed) break;
        runnerState.running++;
        publishRunEvent(claimed.id, { type: "status", run: toRunView(claimed) });
        void executeRun(claimed).finally(() => {
          runnerState.running--;
          kickWorker();
        });
      }
    } while (runnerState.pumpAgain);
  } finally {
    runnerState.pumping = false;
  }
}

export function startRunner() {
  if (runnerState.ready) return;
  runnerState.ready = applyMigrations()
    .then(recover)
    .catch((error: unknown) => {
      console.error("Could not recover interrupted runs", error);
    });
  void runnerState.ready.then(() => {
    void checkBinaryData();
    void warmSandbox(engineLimits().sandboxMemoryBytes).catch((error: unknown) => {
      console.error("The code sandbox could not be started ahead of the first run", error);
    });
    startMaintenance();
    startTemplateReviewSweep();
    kickScheduler();
    kickUsageEvents();
    kickWorker();
  });
}

export function kickWorker() {
  startRunner();
  void pump().catch((error: unknown) => {
    console.error("The run worker stopped unexpectedly", error);
  });
}
