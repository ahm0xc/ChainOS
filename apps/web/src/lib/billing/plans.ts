export const planIds = ["free", "basic", "pro", "scale"] as const;

export type PlanId = (typeof planIds)[number];

export const billingIntervals = ["month", "year"] as const;

export type BillingInterval = (typeof billingIntervals)[number];

export type PlanLimits = {
  runsPerMonth: number;
  activeWorkflows: number | null;
  concurrentRuns: number;
  minScheduleIntervalMinutes: number;
  runHistoryDays: number;
  assistantMessagesPerDay: number;
};

export type Plan = PlanLimits & {
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  overagePerThousand: number | null;
};

export const plans: Record<PlanId, Plan> = {
  free: {
    name: "Free",
    monthlyPrice: 0,
    yearlyPrice: 0,
    runsPerMonth: 500,
    activeWorkflows: 3,
    concurrentRuns: 1,
    minScheduleIntervalMinutes: 15,
    runHistoryDays: 3,
    assistantMessagesPerDay: 10,
    overagePerThousand: null,
  },
  basic: {
    name: "Basic",
    monthlyPrice: 12,
    yearlyPrice: 120,
    runsPerMonth: 10000,
    activeWorkflows: 20,
    concurrentRuns: 5,
    minScheduleIntervalMinutes: 1,
    runHistoryDays: 14,
    assistantMessagesPerDay: 50,
    overagePerThousand: 1.5,
  },
  pro: {
    name: "Pro",
    monthlyPrice: 29,
    yearlyPrice: 290,
    runsPerMonth: 50000,
    activeWorkflows: null,
    concurrentRuns: 20,
    minScheduleIntervalMinutes: 1,
    runHistoryDays: 30,
    assistantMessagesPerDay: 150,
    overagePerThousand: 1,
  },
  scale: {
    name: "Scale",
    monthlyPrice: 99,
    yearlyPrice: 990,
    runsPerMonth: 250000,
    activeWorkflows: null,
    concurrentRuns: 50,
    minScheduleIntervalMinutes: 1,
    runHistoryDays: 90,
    assistantMessagesPerDay: 500,
    overagePerThousand: 0.6,
  },
};

export const usageEventName = "workflow_run";

export const usageWindowDays = 30;

export const usageHistoryMonths = 6;
