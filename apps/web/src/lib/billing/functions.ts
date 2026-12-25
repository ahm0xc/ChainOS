import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import { billingEnabled } from "./config";
import * as service from "./service";
import { billingStateFor, usageStateFor } from "./state";
import type { BillingState, UsageState } from "./state";

export type { BillingState, UsageState } from "./state";

export const getBillingState = createServerFn({ method: "GET" }).handler(
  async (): Promise<BillingState> => {
    if (!billingEnabled) return { enabled: false };
    const user = await requireUser();
    return billingStateFor(user.id);
  },
);

export const getUsage = createServerFn({ method: "GET" }).handler(async (): Promise<UsageState> => {
  const user = await requireUser();
  return usageStateFor(user.id);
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
