import { and, eq, sql } from "drizzle-orm";

import { env } from "~/env";
import { checkBinaryData } from "~/lib/binary-data/run-files";
import { db } from "~/lib/db";
import { applyMigrations } from "~/lib/db/migrate";
import { run } from "~/lib/db/schema";

import { executeRun } from "./execute-run";
import { startMaintenance } from "./maintenance";
import { kickScheduler } from "./scheduler";
import { runnerState } from "./state";

async function recover() {
  await db
    .update(run)
    .set({
      status: "error",
      error: { message: "The server restarted while this run was in progress.", nodeId: null },
      finishedAt: new Date(),
    })
    .where(eq(run.status, "running"));
}

async function claim() {
  const [claimed] = await db
    .update(run)
    .set({ status: "running", startedAt: new Date() })
    .where(
      and(
        eq(run.status, "queued"),
        eq(run.id, sql`(select id from run where status = 'queued' order by id limit 1)`),
      ),
    )
    .returning();
  return claimed ?? null;
}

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
      while (runnerState.running < env.MAX_CONCURRENT_RUNS) {
        const claimed = await claim();
        if (!claimed) break;
        runnerState.running++;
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
    startMaintenance();
    kickScheduler();
  });
}

export function kickWorker() {
  startRunner();
  void pump().catch((error: unknown) => {
    console.error("The run worker stopped unexpectedly", error);
  });
}
