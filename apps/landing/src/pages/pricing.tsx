import { Island, useHead } from "@hamur/adapter-react";
import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, pricing } from "../content.ts";
import PricingPlans from "../islands/pricing-plans.tsx";

export default function PricingPage() {
  useHead({ title: "Pricing · ChainOS" });

  return (
    <main id="top" className="overflow-x-clip pt-32 pb-16 sm:pt-40 sm:pb-24">
      <Container className="relative z-10">
        <header className="animate-rise pb-30 lg:pb-12">
          <h1 className="max-w-[640px] text-[34px]/10 font-medium tracking-[-0.025em] text-balance sm:text-[44px]/[52px]">
            {pricing.title}
          </h1>
          <p className="text-ink/80 mt-4 max-w-[560px] text-[17px]/7 text-pretty">{pricing.lead}</p>
        </header>
      </Container>
      <div className="relative">
        <div aria-hidden="true" className="ice-flank" />
        <Container className="relative z-10">
          <div className="animate-rise [animation-delay:140ms]">
            <Island component={PricingPlans} />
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
      </div>
    </main>
  );
}
