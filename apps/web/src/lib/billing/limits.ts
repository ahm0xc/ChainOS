import { and, count, eq, isNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { db } from "~/lib/db";
import { billingAccount, billingUsage, project, workflow } from "~/lib/db/schema";

import { billingEnabled } from "./config";
import { planIds, plans } from "./plans";
import type { PlanId } from "./plans";
import { currentPeriod, getUserPlan, recordRun } from "./service";
import { queueUsageEvent } from "./usage-events";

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

export async function checkRunAllowance(projectId: string): Promise<BillableOwner | null> {
  if (!billingEnabled) return null;
  const [found] = await db
    .select({ ownerId: project.ownerId, plan: billingAccount.plan, runs: billingUsage.runs })
    .from(project)
    .leftJoin(billingAccount, eq(billingAccount.userId, project.ownerId))
    .leftJoin(
      billingUsage,
      and(eq(billingUsage.userId, project.ownerId), eq(billingUsage.period, currentPeriod())),
    )
    .where(eq(project.id, projectId));
  if (!found) return null;
  const plan = found.plan ?? "free";
  if (plan === "free" && (found.runs ?? 0) >= plans.free.runsPerMonth) throw runLimitError();
  return { ownerId: found.ownerId, plan };
}

export async function countBillableRun(owner: BillableOwner, runId: string) {
  await recordRun(owner.ownerId);
  if (owner.plan !== "free") queueUsageEvent(owner.ownerId, runId);
}

export async function assertCanActivateWorkflow(ownerId: string) {
  if (!billingEnabled) return;
  const limit = plans[await getUserPlan(ownerId)].activeWorkflows;
  if (limit === null) return;
  const [active] = await db
    .select({ total: count() })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(
      and(
        eq(project.ownerId, ownerId),
        eq(workflow.isActive, true),
        isNull(workflow.deletedAt),
        isNull(project.deletedAt),
      ),
    );
  if ((active?.total ?? 0) >= limit) {
    throw new Error(
      `Your plan allows ${limit} active workflows. Turn one off or upgrade your plan.`,
    );
  }
}

export function clampScheduleTime(next: Date, firedAt: Date, plan: PlanId | null) {
  if (!billingEnabled) return next;
  const earliest = firedAt.getTime() + plans[plan ?? "free"].minScheduleIntervalMinutes * minute;
  return next.getTime() < earliest ? new Date(earliest) : next;
}

export async function historyDaysOf(ownerId: string) {
  if (!billingEnabled) return null;
  return plans[await getUserPlan(ownerId)].runHistoryDays;
}
