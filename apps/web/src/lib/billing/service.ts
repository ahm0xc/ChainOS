import { errors } from "@polar-sh/sdk/2026-10";
import type { models } from "@polar-sh/sdk/2026-10";
import {
  createCustomers,
  getStateExternalCustomers,
  listCustomers,
  updateCustomers,
} from "@polar-sh/sdk/2026-10/services/customers";
import { and, eq, sql } from "drizzle-orm";

import { db } from "~/lib/db";
import { billingAccount, billingUsage } from "~/lib/db/schema";

import { planForProduct } from "./config";
import type { PlanId } from "./plans";
import { polarClient } from "./polar";

export type BillingAccount = typeof billingAccount.$inferSelect;

export type CustomerState = Pick<models.CustomerState, "active_subscriptions">;

export async function getBillingAccount(userId: string): Promise<BillingAccount | null> {
  const [account] = await db
    .select()
    .from(billingAccount)
    .where(eq(billingAccount.userId, userId))
    .limit(1);
  return account ?? null;
}

export async function chooseFreePlan(userId: string) {
  await db.insert(billingAccount).values({ userId, plan: "free" }).onConflictDoNothing();
}

export async function getUserPlan(userId: string): Promise<PlanId> {
  const account = await getBillingAccount(userId);
  return account?.plan ?? "free";
}

export function currentPeriod(date = new Date()) {
  return date.toISOString().slice(0, 7);
}

export async function getMonthlyRuns(userId: string) {
  const [usage] = await db
    .select({ runs: billingUsage.runs })
    .from(billingUsage)
    .where(and(eq(billingUsage.userId, userId), eq(billingUsage.period, currentPeriod())))
    .limit(1);
  return usage?.runs ?? 0;
}

export async function recordRun(userId: string) {
  await db
    .insert(billingUsage)
    .values({ userId, period: currentPeriod(), runs: 1 })
    .onConflictDoUpdate({
      target: [billingUsage.userId, billingUsage.period],
      set: { runs: sql`${billingUsage.runs} + 1` },
    });
}

export async function ensurePolarCustomer(user: { id: string; email: string; name: string }) {
  if (!polarClient) return;
  const existing = await listCustomers(polarClient)({ email: user.email });
  const customer = existing.items.find((candidate) => candidate.type === "individual");
  if (customer?.external_id === user.id) return;
  if (customer) {
    if (customer.external_id) {
      throw new Error("This email is already linked to another billing customer.");
    }
    await updateCustomers(polarClient)(customer.id, { external_id: user.id });
    return;
  }
  await createCustomers(polarClient)({ email: user.email, name: user.name, external_id: user.id });
}

export async function syncPlanFromPolar(userId: string) {
  if (!polarClient) return;
  try {
    const state = await getStateExternalCustomers(polarClient)(userId);
    await applyCustomerState(userId, state);
  } catch (error) {
    if (error instanceof errors.ResourceNotFound) return;
    throw error;
  }
}

export async function applyCustomerState(userId: string, state: CustomerState) {
  const match = state.active_subscriptions
    .map((subscription) => ({ subscription, product: planForProduct(subscription.product_id) }))
    .find((candidate) => candidate.product !== null);

  if (!match?.product) {
    await db
      .update(billingAccount)
      .set({
        plan: "free",
        interval: null,
        polarSubscriptionId: null,
        subscriptionStatus: null,
        currentPeriodEnd: null,
      })
      .where(eq(billingAccount.userId, userId));
    return;
  }

  const values = {
    plan: match.product.plan,
    interval: match.product.interval,
    polarSubscriptionId: match.subscription.id,
    subscriptionStatus: match.subscription.status,
    currentPeriodEnd: new Date(match.subscription.current_period_end),
  };

  await db
    .insert(billingAccount)
    .values({ userId, ...values })
    .onConflictDoUpdate({
      target: billingAccount.userId,
      set: { ...values, updatedAt: new Date() },
    });
}
