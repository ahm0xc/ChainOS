import { CardIcon as CardBoldIcon } from "@solar-icons/react/bold/card";
import { ChecklistIcon as ChecklistBoldIcon } from "@solar-icons/react/bold/checklist";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useTransition } from "react";

import { Link } from "~/components/app/link";
import { notifyError } from "~/components/app/notify";
import { PageBody } from "~/components/app/page";
import { PlanCards, formatPrice, planLimits } from "~/components/billing/plan-cards";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from "~/components/ui/tray";
import { authClient } from "~/lib/auth/client";
import { getBillingState } from "~/lib/billing/functions";
import { plans } from "~/lib/billing/plans";
import type { BillingInterval, PlanId } from "~/lib/billing/plans";
import { streamed, useStreamed } from "~/lib/router/streamed";

export const Route = createFileRoute("/(app)/_shell/settings/billing")({
  beforeLoad: ({ context }) => {
    if (!context.billing.enabled) throw redirect({ to: "/" });
  },
  loader: () => streamed(getBillingState()),
  component: Billing,
  pendingComponent: BillingPending,
});

const dateFormat = new Intl.DateTimeFormat("en", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

function priceLabel(planId: PlanId, interval: BillingInterval | null) {
  const plan = plans[planId];
  if (plan.monthlyPrice === 0) return "Free";
  if (interval === "year") return `${formatPrice(plan.yearlyPrice)} per year`;
  return `${formatPrice(plan.monthlyPrice)} per month`;
}

function statusLabel(status: string) {
  const words = status.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <TrayRow className="flex-row items-center justify-between gap-4">
      <span className="text-fg-tertiary text-[13px]/5 tracking-[-0.005em]">{label}</span>
      <span className="text-fg-primary text-right text-[13px]/5 font-medium tracking-[-0.01em] tabular-nums">
        {children}
      </span>
    </TrayRow>
  );
}

function ManageSubscriptionButton() {
  const [pending, startTransition] = useTransition();

  function openPortal() {
    startTransition(async () => {
      try {
        const { error } = await authClient.customer.portal();
        if (error) {
          notifyError(
            "Couldn’t open the billing portal",
            new Error(error.message ?? "The billing portal did not open."),
          );
        }
      } catch (error) {
        notifyError("Couldn’t open the billing portal", error);
      }
    });
  }

  return (
    <Button disabled={pending} onClick={openPortal}>
      {pending && <Spinner data-icon="inline-start" className="text-current" />}
      Manage subscription
    </Button>
  );
}

function Billing() {
  const state = useStreamed(Route.useLoaderData());
  if (!state.enabled) return null;

  const plan = plans[state.plan];
  const isPaid = state.plan !== "free";

  return (
    <PageBody className="max-w-[720px]">
      <Tray>
        <TrayHeader>
          <CardBoldIcon />
          <TrayTitle>Plan</TrayTitle>
          <TrayDescription>
            {isPaid
              ? "Invoices, plan changes and cancellation live in the Polar portal."
              : "Upgrade for more runs, workflows and history."}
          </TrayDescription>
        </TrayHeader>
        <TrayPanel>
          <DetailRow label="Current plan">
            <span className="inline-flex items-center gap-2">
              {state.subscriptionStatus && state.subscriptionStatus !== "active" && (
                <Badge variant="warning">{statusLabel(state.subscriptionStatus)}</Badge>
              )}
              {plan.name}
            </span>
          </DetailRow>
          <DetailRow label="Price">{priceLabel(state.plan, state.interval)}</DetailRow>
          {state.currentPeriodEnd !== null && (
            <DetailRow label="Renews on">
              <span suppressHydrationWarning>{dateFormat.format(state.currentPeriodEnd)}</span>
            </DetailRow>
          )}
          <TrayFooter>
            <Button variant="secondary" nativeButton={false} render={<Link to="/usage" />}>
              View usage
            </Button>
            {isPaid && <ManageSubscriptionButton />}
          </TrayFooter>
        </TrayPanel>
      </Tray>

      <Tray>
        <TrayHeader>
          <ChecklistBoldIcon />
          <TrayTitle>Plan limits</TrayTitle>
        </TrayHeader>
        <TrayPanel>
          {planLimits(state.plan).map((limit) => (
            <DetailRow key={limit.label} label={limit.label}>
              {limit.value}
            </DetailRow>
          ))}
        </TrayPanel>
      </Tray>

      {!isPaid && (
        <div className="flex flex-col gap-3 pt-2">
          <h2 className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.005em]">
            Upgrade your plan
          </h2>
          <PlanCards currentPlan={state.plan} />
        </div>
      )}
    </PageBody>
  );
}

function BillingPending() {
  return (
    <PageBody className="max-w-[720px]">
      {[3, 5].map((rows, index) => (
        <Tray key={index}>
          <TrayHeader>
            <Skeleton className="size-[15px] rounded-[4px]" />
            <Skeleton className="h-3 w-24" />
          </TrayHeader>
          <TrayPanel>
            {Array.from({ length: rows }, (_, row) => (
              <TrayRow key={row} className="flex-row items-center justify-between gap-4">
                <Skeleton className="my-1 h-3 w-28" />
                <Skeleton className="my-1 h-3 w-20" />
              </TrayRow>
            ))}
          </TrayPanel>
        </Tray>
      ))}
    </PageBody>
  );
}
