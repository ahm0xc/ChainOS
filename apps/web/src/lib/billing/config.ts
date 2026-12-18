import { env } from "~/env";

import type { BillingInterval, PlanId } from "./plans";

type PaidPlanId = Exclude<PlanId, "free">;

export type BillingProductSlug = `${PaidPlanId}-${BillingInterval}`;

export type BillingProduct = {
  slug: BillingProductSlug;
  plan: PaidPlanId;
  interval: BillingInterval;
  productId: string;
};

const configuredProducts = [
  { plan: "basic", interval: "month", productId: env.INTERNAL_POLAR_PRODUCT_BASIC_MONTHLY },
  { plan: "basic", interval: "year", productId: env.INTERNAL_POLAR_PRODUCT_BASIC_YEARLY },
  { plan: "pro", interval: "month", productId: env.INTERNAL_POLAR_PRODUCT_PRO_MONTHLY },
  { plan: "pro", interval: "year", productId: env.INTERNAL_POLAR_PRODUCT_PRO_YEARLY },
  { plan: "scale", interval: "month", productId: env.INTERNAL_POLAR_PRODUCT_SCALE_MONTHLY },
  { plan: "scale", interval: "year", productId: env.INTERNAL_POLAR_PRODUCT_SCALE_YEARLY },
] satisfies { plan: PaidPlanId; interval: BillingInterval; productId: string | undefined }[];

const completeProducts: BillingProduct[] = configuredProducts.flatMap(
  ({ plan, interval, productId }) =>
    productId ? [{ slug: `${plan}-${interval}` as const, plan, interval, productId }] : [],
);

export const billingEnabled =
  Boolean(env.INTERNAL_POLAR_ACCESS_TOKEN && env.INTERNAL_POLAR_WEBHOOK_SECRET) &&
  completeProducts.length === configuredProducts.length;

export const billingProducts: BillingProduct[] = billingEnabled ? completeProducts : [];

export function planForProduct(
  productId: string,
): { plan: PlanId; interval: BillingInterval } | null {
  const product = billingProducts.find((candidate) => candidate.productId === productId);
  return product ? { plan: product.plan, interval: product.interval } : null;
}

export const totalConcurrentRuns = env.INTERNAL_MAX_TOTAL_CONCURRENT_RUNS;
