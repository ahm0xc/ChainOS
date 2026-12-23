import { errors } from "@polar-sh/sdk/2026-10";
import type { PolarCore, models } from "@polar-sh/sdk/2026-10";
import {
  createCustomers,
  getExternalCustomers,
  getStateExternalCustomers,
  listCustomers,
  updateCustomers,
} from "@polar-sh/sdk/2026-10/services/customers";
import { and, eq, isNull, lt, or } from "drizzle-orm";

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

type PolarUser = { id: string; email: string; name: string };

async function linkPolarCustomer(client: PolarCore, user: PolarUser) {
  const existing = await listCustomers(client)({ email: user.email });
  const customer = existing.items.find((candidate) => candidate.type === "individual");
  if (customer?.external_id === user.id) return;
  if (customer) {
    if (customer.external_id) {
      throw new Error("This email is already linked to another billing customer.");
    }
    await updateCustomers(client)(customer.id, { external_id: user.id });
    return;
  }
  await createCustomers(client)({ email: user.email, name: user.name, external_id: user.id });
}

async function hasPolarCustomer(client: PolarCore, userId: string) {
  try {
    await getExternalCustomers(client)(userId);
    return true;
  } catch (error) {
    if (error instanceof errors.ResourceNotFound) return false;
    throw error;
  }
}

export async function ensurePolarCustomer(user: PolarUser) {
  const client = polarClient;
  if (!client) return;
  try {
    await linkPolarCustomer(client, user);
  } catch (error) {
    if (await hasPolarCustomer(client, user.id)) return;
    try {
      await linkPolarCustomer(client, user);
    } catch {
      throw error;
    }
  }
}

export async function syncPlanFromPolar(userId: string) {
  if (!polarClient) return;
  const fetchedAt = new Date();
  try {
    const state = await getStateExternalCustomers(polarClient)(userId);
    await applyCustomerState(userId, state, fetchedAt);
  } catch (error) {
    if (error instanceof errors.ResourceNotFound) return;
    throw error;
  }
}

async function applyCustomerState(userId: string, state: CustomerState, fetchedAt: Date) {
  const match = state.active_subscriptions
    .map((subscription) => ({ subscription, product: planForProduct(subscription.product_id) }))
    .find((candidate) => candidate.product !== null);
  const isOlder = or(isNull(billingAccount.syncedAt), lt(billingAccount.syncedAt, fetchedAt));

  if (!match?.product) {
    await db
      .update(billingAccount)
      .set({
        plan: "free",
        interval: null,
        polarSubscriptionId: null,
        subscriptionStatus: null,
        currentPeriodEnd: null,
        syncedAt: fetchedAt,
      })
      .where(and(eq(billingAccount.userId, userId), isOlder));
    return;
  }

  const values = {
    plan: match.product.plan,
    interval: match.product.interval,
    polarSubscriptionId: match.subscription.id,
    subscriptionStatus: match.subscription.status,
    currentPeriodEnd: new Date(match.subscription.current_period_end),
    syncedAt: fetchedAt,
  };

  // A state read later than this one may already be stored; the start time of each read orders them.
  await db
    .insert(billingAccount)
    .values({ userId, ...values })
    .onConflictDoUpdate({
      target: billingAccount.userId,
      set: { ...values, updatedAt: new Date() },
      setWhere: isOlder,
    });
}
