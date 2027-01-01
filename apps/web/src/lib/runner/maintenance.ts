import { and, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

import { conversationRetentionDays } from "~/lib/assistant/config";
import { pruneConversations } from "~/lib/assistant/conversations";
import { pruneUsage } from "~/lib/assistant/usage";
import { historyDaysOf } from "~/lib/billing/limits";
import { sweepRunFiles } from "~/lib/binary-data/run-files";
import { db } from "~/lib/db";
import { project, run, user, workflow, workflowSnapshot } from "~/lib/db/schema";
import { pruneActivity } from "~/lib/mcp/activity";
import { settingsOf } from "~/lib/settings/queries";

import { renewPluginWebhooks } from "./plugin-webhooks";
import { runnerState } from "./state";

const day = 24 * 60 * 60 * 1000;
const hour = 60 * 60 * 1000;
const finished = ["success", "error", "canceled"] as const;

async function pruneAssistant() {
  await pruneConversations(new Date(Date.now() - conversationRetentionDays * day));
  await pruneUsage(new Date(Date.now() - 2 * day));
}

export async function runMaintenance() {
  await sweepRunFiles().catch((error: unknown) => {
    console.error(
      `Could not clear leftover files. ${error instanceof Error ? error.message : String(error)}`,
    );
  });

  await renewPluginWebhooks().catch((error: unknown) => {
    console.error(
      `Could not renew plugin webhooks. ${error instanceof Error ? error.message : String(error)}`,
    );
  });

  await pruneAssistant().catch((error: unknown) => {
    console.error(
      `Could not clear old assistant conversations. ${error instanceof Error ? error.message : String(error)}`,
    );
  });

  const owners = await db.select({ id: user.id }).from(user);
  for (const owner of owners) {
    const settings = await settingsOf(owner.id);
    const planDays = await historyDaysOf(owner.id);
    const runRetentionDays =
      planDays === null ? settings.runRetentionDays : Math.min(settings.runRetentionDays, planDays);
    const ownedProjects = db
      .select({ id: project.id })
      .from(project)
      .where(eq(project.ownerId, owner.id));

    await db
      .delete(run)
      .where(
        and(
          inArray(run.projectId, ownedProjects),
          inArray(run.status, finished),
          lt(run.createdAt, new Date(Date.now() - runRetentionDays * day)),
        ),
      );

    await pruneActivity(owner.id, new Date(Date.now() - settings.runRetentionDays * day));

    await db.delete(run).where(
      and(
        inArray(run.status, finished),
        sql`${run.id} in (
          select ranked.id from (
            select r.id as id,
              row_number() over (partition by r.workflow_id order by r.id desc) as position
            from run r
            inner join project p on p.id = r.project_id
            where p.owner_id = ${owner.id}
          ) ranked
          where ranked.position > ${settings.maxRunsPerWorkflow}
        )`,
      ),
    );

    const trashCutoff = new Date(Date.now() - settings.trashRetentionDays * day);
    await db
      .delete(workflow)
      .where(
        and(
          inArray(workflow.projectId, ownedProjects),
          isNotNull(workflow.deletedAt),
          lt(workflow.deletedAt, trashCutoff),
        ),
      );
    await db
      .delete(project)
      .where(
        and(
          eq(project.ownerId, owner.id),
          isNotNull(project.deletedAt),
          lt(project.deletedAt, trashCutoff),
        ),
      );
  }

  // The hour of grace keeps a snapshot that was just created for a run whose row is not inserted yet.
  await db
    .delete(workflowSnapshot)
    .where(
      and(
        isNull(workflowSnapshot.version),
        lt(workflowSnapshot.createdAt, new Date(Date.now() - hour)),
        sql`${workflowSnapshot.id} not in (select snapshot_id from run)`,
        sql`${workflowSnapshot.id} not in (select published_snapshot_id from workflow where published_snapshot_id is not null)`,
      ),
    );
}

export function startMaintenance() {
  if (runnerState.maintenanceTimer) return;
  const tick = () => {
    void runMaintenance().catch((error: unknown) => {
      console.error("Maintenance failed", error);
    });
  };
  runnerState.maintenanceTimer = setInterval(tick, hour);
  runnerState.maintenanceTimer.unref?.();
  tick();
}
