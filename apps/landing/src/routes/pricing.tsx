import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, pricing } from "../content.ts";
import { PricingPlans } from "../sections/pricing-plans.tsx";

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
});

function PricingPage() {
  useEffect(() => {
    const previous = document.title;
    document.title = "Pricing · ChainOS";
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <main id="top" className="pt-32 pb-16 sm:pt-40 sm:pb-24">
      <Container>
        <header className="animate-rise pb-10 sm:pb-12">
          <h1 className="max-w-[640px] text-[34px]/10 font-medium tracking-[-0.025em] text-balance sm:text-[44px]/[52px]">
            {pricing.title}
          </h1>
          <p className="text-muted mt-4 max-w-[560px] text-[17px]/7 text-pretty">{pricing.lead}</p>
        </header>
        <div className="animate-rise [animation-delay:140ms]">
          <PricingPlans />
          <section
            aria-labelledby="self-hosted-title"
            className="bg-page mt-4 flex flex-col gap-6 rounded-[14px] p-6 shadow-[0_0_0_0.5px_var(--color-line)] sm:p-7 lg:flex-row lg:items-center lg:justify-between lg:gap-10"
          >
            <div>
              <h2
                id="self-hosted-title"
                className="flex items-baseline gap-3 text-[15px]/6 font-medium tracking-[-0.01em]"
              >
                {pricing.selfHost.title}
                <span className="text-code text-[13px]/5">{pricing.selfHost.price}</span>
              </h2>
              <p className="text-muted mt-2 max-w-[560px] text-[14px]/6 text-pretty">
                {pricing.selfHost.body}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <LinkButton href={links.selfHostAction.href} size="lg">
                {links.selfHostAction.label}
              </LinkButton>
              <a
                href={links.github.href}
                className="inline-flex items-center gap-1.5 text-[13px]/5 font-medium hover:underline"
              >
                {links.github.label}
                <ArrowRightIcon size={13} />
              </a>
            </div>
          </section>
          <p className="text-faint mt-6 max-w-[720px] text-[13px]/5 text-pretty">
            {pricing.footnote}
          </p>
        </div>
      </Container>
    </main>
  );
}
