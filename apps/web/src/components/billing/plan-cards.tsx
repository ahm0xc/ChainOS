import { CheckIcon } from "@solar-icons/react/outline/check";
import { cn } from "cn";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { ScribbleNote } from "~/components/ui/scribble-note";
import { Spinner } from "~/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { authClient } from "~/lib/auth/client";
import { prepareCheckout } from "~/lib/billing/functions";
import { planIds, plans } from "~/lib/billing/plans";
import type { BillingInterval, PlanId } from "~/lib/billing/plans";

const recommendedPlan: PlanId = "basic";

const numberFormat = new Intl.NumberFormat("en");

export function formatCount(value: number) {
  return numberFormat.format(value);
}

export function formatPrice(value: number) {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function plural(count: number, one: string, many: string) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

export function planLimits(planId: PlanId) {
  const plan = plans[planId];
  return [
    {
      label: "Runs per month",
      value: formatCount(plan.runsPerMonth),
      detail:
        plan.overagePerThousand === null
          ? null
          : `Then ${formatPrice(plan.overagePerThousand)} per 1,000 runs`,
    },
    {
      label: "Active workflows",
      value: plan.activeWorkflows === null ? "Unlimited" : formatCount(plan.activeWorkflows),
      detail: null,
    },
    { label: "Concurrent runs", value: formatCount(plan.concurrentRuns), detail: null },
    {
      label: "Fastest schedule",
      value:
        plan.minScheduleIntervalMinutes === 1
          ? "Every minute"
          : `Every ${plan.minScheduleIntervalMinutes} minutes`,
      detail: null,
    },
    { label: "Run history", value: plural(plan.runHistoryDays, "day", "days"), detail: null },
  ];
}

function planFeatures(planId: PlanId) {
  const plan = plans[planId];
  return [
    {
      text: `${formatCount(plan.runsPerMonth)} runs per month`,
      detail:
        plan.overagePerThousand === null
          ? null
          : `Then ${formatPrice(plan.overagePerThousand)} per 1,000 runs`,
    },
    {
      text:
        plan.activeWorkflows === null
          ? "Unlimited active workflows"
          : plural(plan.activeWorkflows, "active workflow", "active workflows"),
      detail: null,
    },
    { text: plural(plan.concurrentRuns, "concurrent run", "concurrent runs"), detail: null },
    {
      text:
        plan.minScheduleIntervalMinutes === 1
          ? "Schedules every minute"
          : `Schedules every ${plan.minScheduleIntervalMinutes} minutes`,
      detail: null,
    },
    { text: `${plural(plan.runHistoryDays, "day", "days")} of run history`, detail: null },
  ];
}

function priceOf(planId: PlanId, interval: BillingInterval) {
  const plan = plans[planId];
  if (plan.monthlyPrice === 0) return { amount: formatPrice(0), note: "No card needed" };
  if (interval === "month")
    return { amount: formatPrice(plan.monthlyPrice), note: "Billed monthly" };
  return {
    amount: formatPrice(plan.yearlyPrice / 12),
    note: `Billed yearly at ${formatPrice(plan.yearlyPrice)}`,
  };
}

export function PlanCards({
  currentPlan,
  onChooseFree,
  scaleRecommended = false,
}: {
  currentPlan?: PlanId;
  onChooseFree?: () => Promise<void>;
  scaleRecommended?: boolean;
}) {
  const [interval, setBillingInterval] = useState<BillingInterval>("month");
  const [pendingPlan, setPendingPlan] = useState<PlanId | null>(null);
  const [failure, setFailure] = useState<{ plan: PlanId; message: string } | null>(null);

  function fail(planId: PlanId, message: string) {
    setFailure({ plan: planId, message });
    setPendingPlan(null);
  }

  async function choose(planId: PlanId) {
    setPendingPlan(planId);
    setFailure(null);
    try {
      if (planId === "free") {
        await onChooseFree?.();
        return;
      }
      await prepareCheckout();
      const { error } = await authClient.checkout({ slug: `${planId}-${interval}` });
      if (error) fail(planId, error.message ?? "Checkout did not open.");
    } catch (error) {
      fail(planId, error instanceof Error ? error.message : "Something went wrong.");
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-center">
        <div className="relative">
          <Tabs
            value={interval}
            onValueChange={(value) => {
              if (value === "month" || value === "year") setBillingInterval(value);
            }}
          >
            <TabsList aria-label="Billing period">
              <TabsTrigger value="month">Monthly</TabsTrigger>
              <TabsTrigger value="year">Yearly</TabsTrigger>
            </TabsList>
          </Tabs>
          <ScribbleNote className="absolute top-3 left-full ml-1 hidden sm:inline-flex">
            2 months free
          </ScribbleNote>
        </div>
      </div>

      <div className="@container">
        <div
          className={cn(
            "grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-4",
            scaleRecommended && "@4xl:my-3",
          )}
        >
          {planIds.map((planId) => {
            const plan = plans[planId];
            const price = priceOf(planId, interval);
            const isCurrent = currentPlan === planId;
            const isPending = pendingPlan === planId;
            const label = isCurrent
              ? "Current plan"
              : planId === "free"
                ? "Continue with Free"
                : currentPlan
                  ? `Upgrade to ${plan.name}`
                  : `Choose ${plan.name}`;
            const canChoose = !isCurrent && (planId !== "free" || onChooseFree !== undefined);
            const isRecommended = planId === recommendedPlan;

            return (
              <Card
                key={planId}
                className={cn(
                  "rounded-[16px]",
                  isRecommended &&
                    "relative z-10 border-promo-edge bg-promo text-promo-fg shadow-[0_12px_32px_-12px_var(--promo)] **:data-[slot=card-description]:text-promo-fg-muted **:data-[slot=card-title]:text-promo-fg",
                  isRecommended && scaleRecommended && "@4xl:scale-[1.04]",
                )}
              >
                <CardHeader>
                  <CardTitle>{plan.name}</CardTitle>
                  <CardDescription>{price.note}</CardDescription>
                </CardHeader>
                <CardContent className="flex grow flex-col gap-4">
                  <div className="flex items-baseline gap-1">
                    <span
                      className={cn(
                        "text-[24px]/8 font-medium tracking-[-0.02em] tabular-nums",
                        isRecommended ? "text-promo-fg" : "text-fg-primary",
                      )}
                    >
                      {price.amount}
                    </span>
                    <span
                      className={cn(
                        "text-[13px]/5",
                        isRecommended ? "text-promo-fg-muted" : "text-fg-tertiary",
                      )}
                    >
                      per month
                    </span>
                  </div>
                  <ul className="flex flex-col gap-2">
                    {planFeatures(planId).map((feature) => (
                      <li key={feature.text} className="flex gap-2">
                        <CheckIcon
                          className={cn(
                            "mt-0.5 size-4 shrink-0",
                            isRecommended ? "text-promo-fg" : "text-fg-muted",
                          )}
                        />
                        <div className="flex min-w-0 flex-col">
                          <span
                            className={cn(
                              "text-[13px]/5 tracking-[-0.005em]",
                              isRecommended ? "text-promo-fg" : "text-fg-secondary",
                            )}
                          >
                            {feature.text}
                          </span>
                          {feature.detail && (
                            <span
                              className={cn(
                                "text-[12.5px]/[18px] tracking-[-0.005em]",
                                isRecommended ? "text-promo-fg-muted" : "text-fg-tertiary",
                              )}
                            >
                              {feature.detail}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {failure?.plan === planId && (
                    <Alert variant="destructive">
                      <AlertTitle>
                        {planId === "free" ? "Couldn’t save your plan" : "Couldn’t open checkout"}
                      </AlertTitle>
                      <AlertDescription>{failure.message}</AlertDescription>
                    </Alert>
                  )}
                </CardContent>
                <CardFooter
                  className={cn(
                    "py-(--card-spacing)",
                    isRecommended && "border-promo-edge bg-transparent",
                  )}
                >
                  <Button
                    variant={isRecommended ? "promo" : "secondary"}
                    className="w-full"
                    disabled={!canChoose || pendingPlan !== null}
                    onClick={() => void choose(planId)}
                  >
                    {isPending && <Spinner data-icon="inline-start" className="text-current" />}
                    {label}
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
