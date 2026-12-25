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

export type UsageState =
  | { enabled: false }
  | (Extract<BillingState, { enabled: true }> & { details: UsageDetails });

export async function billingStateFor(userId: string): Promise<BillingState> {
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

export async function usageStateFor(userId: string): Promise<UsageState> {
  if (!billingEnabled) return { enabled: false };
  const [state, details] = await Promise.all([billingStateFor(userId), getUsageDetails(userId)]);
  if (!state.enabled) return { enabled: false };
  return { ...state, details };
}
