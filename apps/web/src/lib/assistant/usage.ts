import { and, eq, gt, lt, sql } from "drizzle-orm";

import { env } from "~/env";
import { billingEnabled } from "~/lib/billing/config";
import { plans } from "~/lib/billing/plans";
import { getUserPlan } from "~/lib/billing/service";
import { db } from "~/lib/db";
import { assistantUsage } from "~/lib/db/schema";

import type { AssistantUsage } from "./types";

export function usageDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export async function dailyLimitOf(userId: string) {
  if (!billingEnabled) return env.AI_DAILY_MESSAGE_LIMIT ?? null;
  return plans[await getUserPlan(userId)].assistantMessagesPerDay;
}

async function usedToday(userId: string) {
  const [row] = await db
    .select({ messages: assistantUsage.messages })
    .from(assistantUsage)
    .where(and(eq(assistantUsage.userId, userId), eq(assistantUsage.day, usageDay())));
  return row?.messages ?? 0;
}

export async function usageOf(userId: string): Promise<AssistantUsage> {
  const [used, limit] = await Promise.all([usedToday(userId), dailyLimitOf(userId)]);
  return { used, limit };
}

// The count goes up in the same statement that checks the limit, so two messages sent at once cannot both take the last one.
export async function takeMessage(
  userId: string,
  knownLimit?: number | null,
): Promise<{ allowed: boolean; usage: AssistantUsage }> {
  const limit = knownLimit === undefined ? await dailyLimitOf(userId) : knownLimit;
  const [row] = await db
    .insert(assistantUsage)
    .values({ userId, day: usageDay(), messages: 1 })
    .onConflictDoUpdate({
      target: [assistantUsage.userId, assistantUsage.day],
      set: { messages: sql`${assistantUsage.messages} + 1` },
      setWhere: limit === null ? undefined : lt(assistantUsage.messages, limit),
    })
    .returning({ messages: assistantUsage.messages });
  if (!row) return { allowed: false, usage: { used: await usedToday(userId), limit } };
  return { allowed: true, usage: { used: row.messages, limit } };
}

export async function refundMessage(userId: string) {
  await db
    .update(assistantUsage)
    .set({ messages: sql`${assistantUsage.messages} - 1` })
    .where(
      and(
        eq(assistantUsage.userId, userId),
        eq(assistantUsage.day, usageDay()),
        gt(assistantUsage.messages, 0),
      ),
    );
}

export async function pruneUsage(before: Date) {
  await db.delete(assistantUsage).where(lt(assistantUsage.day, usageDay(before)));
}

export function limitMessage(usage: AssistantUsage) {
  const upgrade = billingEnabled ? " Upgrade your plan for more." : "";
  return `You have used all ${usage.limit} assistant messages for today. The count resets at midnight UTC.${upgrade}`;
}
