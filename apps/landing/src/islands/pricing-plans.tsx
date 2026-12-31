import { CheckIcon } from "@solar-icons/react/outline/check";
import { useState } from "react";

import { LinkButton } from "../components/link-button.tsx";
import { Segmented } from "../components/segmented.tsx";
import { links, pricing } from "../content.ts";
import type { BillingInterval } from "../content.ts";

type Plan = (typeof pricing.plans)[number];

function formatPrice(value: number) {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function priceOf(plan: Plan, interval: BillingInterval) {
  if (plan.monthlyPrice === 0) return { amount: formatPrice(0), note: pricing.freeNote };
  if (interval === "month")
    return { amount: formatPrice(plan.monthlyPrice), note: pricing.monthlyNote };
  return {
    amount: formatPrice(plan.yearlyPrice / 12),
    note: `${pricing.yearlyBilled} ${formatPrice(plan.yearlyPrice)}`,
  };
}

function PlanCard({ plan, interval }: { plan: Plan; interval: BillingInterval }) {
  const price = priceOf(plan, interval);

  return (
    <li className={`flex flex-col p-6 sm:p-7 ${plan.recommended ? "bg-canvas" : "bg-page"}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px]/6 font-medium tracking-[-0.01em]">{plan.name}</h2>
        {plan.recommended ? (
          <span className="text-code text-[12px]/5 font-medium">{pricing.recommendedLabel}</span>
        ) : null}
      </div>
      <p className="mt-5 flex items-baseline gap-1.5">
        <span className="text-[36px]/10 font-medium tracking-[-0.03em] tabular-nums">
          {price.amount}
        </span>
        <span className="text-muted text-[13px]/5">{pricing.perMonth}</span>
      </p>
      <p className="text-muted mt-1 text-[13px]/5">{price.note}</p>
      <LinkButton
        href={links.choosePlan.href}
        variant={plan.recommended ? "primary" : "secondary"}
        size="lg"
        className="mt-6 w-full"
      >
        {plan.action}
      </LinkButton>
      <ul className="mt-7 flex flex-col gap-3">
        {plan.features.map((feature) => (
          <li key={feature.text} className="flex gap-2.5">
            <CheckIcon size={14} className="text-muted mt-[5px] shrink-0" />
            <span className="flex min-w-0 flex-col">
              <span className="text-soft text-[14px]/6">{feature.text}</span>
              {feature.detail ? (
                <span className="text-muted text-[13px]/5">{feature.detail}</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

export default function PricingPlans() {
  const [interval, setBillingInterval] = useState<BillingInterval>("month");

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Segmented
          label="Billing period"
          items={pricing.intervals}
          value={interval}
          onChange={setBillingInterval}
        />
        <p className="text-ink lg:text-code text-[13px]/5">{pricing.yearlyNote}</p>
      </div>
      <ul className="bg-line mt-6 grid gap-px overflow-hidden rounded-[14px] shadow-[0_0_0_0.5px_var(--color-line)] sm:grid-cols-2 lg:grid-cols-4">
        {pricing.plans.map((plan) => (
          <PlanCard key={plan.name} plan={plan} interval={interval} />
        ))}
      </ul>
    </div>
  );
}
