import type { JsonValue } from "@repo/engine/graph";
import { nextRunsOf } from "@repo/engine/schedule";
import type { Schedule } from "@repo/engine/schedule";
import { and, eq, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { db } from "~/lib/db";
import { billingAccount, billingUsage, project, workflow } from "~/lib/db/schema";
import type { RunTrigger } from "~/lib/db/schema";

import { billingEnabled } from "./config";
import { planIds, plans } from "./plans";
import type { PlanId } from "./plans";
import { polarClient } from "./polar";
import { currentPeriod, getUserPlan } from "./service";

const runLimitErrorName = "RunLimitError";
const minute = 60 * 1000;

export type BillableOwner = { ownerId: string; plan: PlanId };

export function runLimitMessage() {
  return `You have used all ${plans.free.runsPerMonth} runs included in the ${plans.free.name} plan this month. Upgrade your plan to keep running workflows.`;
}

export function runLimitError() {
  const error = new Error(runLimitMessage());
  error.name = runLimitErrorName;
  return error;
}

export function isRunLimitError(error: unknown): error is Error {
  return error instanceof Error && error.name === runLimitErrorName;
}

export function concurrentRunsSql(plan: SQL) {
  const cases = sql.join(
    planIds.map((id) => sql`when ${id} then ${plans[id].concurrentRuns}`),
    sql` `,
  );
  return sql`(case coalesce(${plan}, 'free') ${cases} else ${plans.free.concurrentRuns} end)`;
}

export async function billableOwnerOf(projectId: string): Promise<BillableOwner | null> {
  if (!billingEnabled) return null;
  const [found] = await db
    .select({ ownerId: project.ownerId, plan: billingAccount.plan })
    .from(project)
    .leftJoin(billingAccount, eq(billingAccount.userId, project.ownerId))
    .where(eq(project.id, projectId));
  if (!found) return null;
  return { ownerId: found.ownerId, plan: found.plan ?? "free" };
}

export function sendsUsageEvents(owner: BillableOwner) {
  return owner.plan !== "free" && polarClient !== null;
}

export type BillableRun = {
  id: string;
  workflowId: string;
  projectId: string;
  snapshotId: string;
  trigger: RunTrigger;
  triggerNodeId: string;
  input: JsonValue;
};

export async function insertBillableRun(owner: BillableOwner, values: BillableRun) {
  const limit = owner.plan === "free" ? plans.free.runsPerMonth : null;
  const reserve = db
    .insert(billingUsage)
    .values({ userId: owner.ownerId, period: currentPeriod(), runs: 1 })
    .onConflictDoUpdate({
      target: [billingUsage.userId, billingUsage.period],
      set: { runs: sql`${billingUsage.runs} + 1` },
      ...(limit === null ? {} : { setWhere: sql`${billingUsage.runs} < ${limit}` }),
    });
  // One atomic batch: each insert runs only if the statement before it changed a row, so a run
  // exists exactly when it was counted, and its usage event exists exactly when the run does.
  const insertRun = db.run(sql`
    insert into run (id, workflow_id, project_id, snapshot_id, trigger, trigger_node_id, input)
    select ${values.id}, ${values.workflowId}, ${values.projectId}, ${values.snapshotId},
      ${values.trigger}, ${values.triggerNodeId}, ${JSON.stringify(values.input)}
    where changes() > 0
  `);
  const results = sendsUsageEvents(owner)
    ? await db.batch([
        reserve,
        insertRun,
        db.run(sql`
          insert into billing_usage_event (run_id, user_id)
          select ${values.id}, ${owner.ownerId}
          where changes() > 0
        `),
      ])
    : await db.batch([reserve, insertRun]);
  if (results[1].rowsAffected === 0) throw runLimitError();
}

function activeWorkflowLimitError(limit: number) {
  return new Error(
    `Your plan allows ${limit} active workflows. Turn one off or upgrade your plan.`,
  );
}

export async function activateWorkflow(ownerId: string, workflowId: string) {
  const limit = billingEnabled ? plans[await getUserPlan(ownerId)].activeWorkflows : null;
  const activeCount = sql`(
    select count(*) from workflow active
    inner join project owned on owned.id = active.project_id
    where owned.owner_id = ${ownerId}
      and active.is_active = 1
      and active.deleted_at is null
      and owned.deleted_at is null
  )`;
  const [activated] = await db
    .update(workflow)
    .set({ isActive: true })
    .where(
      and(
        eq(workflow.id, workflowId),
        limit === null
          ? undefined
          : or(eq(workflow.isActive, true), sql`${activeCount} < ${limit}`),
      ),
    )
    .returning({ id: workflow.id });
  if (!activated && limit !== null) throw activeWorkflowLimitError(limit);
}

export function clampScheduleTime(
  schedule: Schedule,
  next: Date,
  lastSlot: Date,
  plan: PlanId | null,
) {
  if (!billingEnabled) return next;
  const earliest =
    Math.floor(lastSlot.getTime() / minute) * minute +
    plans[plan ?? "free"].minScheduleIntervalMinutes * minute;
  if (next.getTime() >= earliest) return next;
  try {
    return nextRunsOf(schedule, new Date(earliest - 1), 1)[0] ?? new Date(earliest);
  } catch {
    return new Date(earliest);
  }
}

export async function historyDaysOf(ownerId: string) {
  if (!billingEnabled) return null;
  return plans[await getUserPlan(ownerId)].runHistoryDays;
}
