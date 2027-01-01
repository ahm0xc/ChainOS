import { CheckIcon } from "@solar-icons/react/outline/check";
import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from "react";

import { ChainosMascot } from "../components/chainos-mascot.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { Segmented } from "../components/segmented.tsx";
import { links, pricing } from "../content.ts";
import type { BillingInterval } from "../content.ts";

type Plan = (typeof pricing.plans)[number];

const recommendedIndex = pricing.plans.findIndex((plan) => plan.recommended);
const celebration = 1800;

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

function PlanCard({
  plan,
  interval,
  onPick,
}: {
  plan: Plan;
  interval: BillingInterval;
  onPick: () => void;
}) {
  const price = priceOf(plan, interval);

  return (
    <li
      onPointerEnter={onPick}
      onFocus={onPick}
      className={`flex flex-col p-6 sm:p-7 ${plan.recommended ? "bg-canvas" : "bg-page"}`}
    >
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
  const [picked, setPicked] = useState(recommendedIndex);
  const [perch, setPerch] = useState(recommendedIndex);
  const [celebrating, setCelebrating] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  function pick(index: number) {
    setPicked(index);
    if (index > 0) setPerch(index);
  }

  function settle(event: PointerEvent) {
    if (event.pointerType === "mouse") pick(recommendedIndex);
  }

  function changeInterval(next: BillingInterval) {
    setBillingInterval(next);
    window.clearTimeout(timerRef.current);
    setCelebrating(next === "year");
    timerRef.current = window.setTimeout(() => setCelebrating(false), celebration);
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Segmented
          label="Billing period"
          items={pricing.intervals}
          value={interval}
          onChange={changeInterval}
        />
        <p className="text-ink lg:text-code text-[13px]/5">{pricing.yearlyNote}</p>
      </div>
      <div className="relative mt-6">
        <div
          className="pointer-events-none absolute right-0 bottom-[calc(100%+68px)] flex justify-center transition-transform duration-500 ease-out sm:right-6 sm:bottom-full lg:right-auto lg:left-0 lg:w-1/4 lg:translate-x-[calc(var(--perch)*100%)]"
          style={{ "--perch": perch } as CSSProperties}
        >
          <ChainosMascot
            mood={celebrating ? "success" : pricing.plans[picked].mood}
            size="clamp(132px, 22vw, 164px)"
            className="translate-y-[23%]"
          />
        </div>
        <ul
          onPointerLeave={settle}
          className="bg-line grid gap-px overflow-hidden rounded-[14px] shadow-[0_0_0_0.5px_var(--color-line)] sm:grid-cols-2 lg:grid-cols-4"
        >
          {pricing.plans.map((plan, index) => (
            <PlanCard key={plan.name} plan={plan} interval={interval} onPick={() => pick(index)} />
          ))}
        </ul>
      </div>
    </div>
  );
}
