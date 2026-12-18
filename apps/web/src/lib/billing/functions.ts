import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import { billingEnabled } from "./config";
import type { BillingInterval, PlanId } from "./plans";
import * as service from "./service";
import { getUsageDetails } from "./usage";
import type { UsageDetails } from "./usage";

export type BillingState =
  | { enabled: false }
  | {
      enabled: true;
      chosen: boolean;
      plan: PlanId;
      interval: BillingInterval | null;
      subscriptionStatus: string | null;
      currentPeriodEnd: number | null;
      runsThisMonth: number;
    };

async function billingStateFor(userId: string): Promise<BillingState> {
  if (!billingEnabled) return { enabled: false };
  const [account, runsThisMonth] = await Promise.all([
    service.getBillingAccount(userId),
    service.getMonthlyRuns(userId),
  ]);
  return {
    enabled: true,
    chosen: account !== null,
    plan: account?.plan ?? "free",
    interval: account?.interval ?? null,
    subscriptionStatus: account?.subscriptionStatus ?? null,
    currentPeriodEnd: account?.currentPeriodEnd?.getTime() ?? null,
    runsThisMonth,
  };
}

export const getBillingState = createServerFn({ method: "GET" }).handler(
  async (): Promise<BillingState> => {
    if (!billingEnabled) return { enabled: false };
    const user = await requireUser();
    return billingStateFor(user.id);
  },
);

export type UsageState =
  | { enabled: false }
  | (Extract<BillingState, { enabled: true }> & { details: UsageDetails });

export const getUsage = createServerFn({ method: "GET" }).handler(async (): Promise<UsageState> => {
  if (!billingEnabled) return { enabled: false };
  const user = await requireUser();
  const [state, details] = await Promise.all([billingStateFor(user.id), getUsageDetails(user.id)]);
  if (!state.enabled) return { enabled: false };
  return { ...state, details };
});

export const continueWithFree = createServerFn({ method: "POST" }).handler(async () => {
  if (!billingEnabled) return;
  const user = await requireUser();
  await service.chooseFreePlan(user.id);
});

export const prepareCheckout = createServerFn({ method: "POST" }).handler(async () => {
  if (!billingEnabled) return;
  const user = await requireUser();
  await service.ensurePolarCustomer(user);
});

export const confirmCheckout = createServerFn({ method: "POST" }).handler(
  async (): Promise<BillingState> => {
    if (!billingEnabled) return { enabled: false };
    const user = await requireUser();
    await service.syncPlanFromPolar(user.id);
    return billingStateFor(user.id);
  },
);
