import { Island } from "@hamur/adapter-react";
import { StarIcon as StarBoldIcon } from "@solar-icons/react/bold/star";
import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { hero, links } from "../content.ts";
import HeroDemo from "../islands/hero-demo.tsx";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative flex h-svh min-h-[720px] flex-col overflow-hidden pt-[88px] sm:pt-[120px]"
    >
      <Container className="animate-rise relative z-10 flex flex-col items-start text-left">
        <a
          href={hero.star.href}
          className="group bg-raised shadow-control text-soft hover:text-ink inline-flex h-7 max-w-full items-center gap-2 rounded-full pr-2.5 pl-3 text-[12.5px]/5 transition-colors"
        >
          <StarBoldIcon
            size={12}

            className="text-code shrink-0 transition-transform duration-200 ease-out group-hover:scale-110"
          />
          <span className="truncate">{hero.star.label}</span>
          <ArrowRightIcon
            size={12}

            className="shrink-0 transition-transform duration-200 ease-out group-hover:translate-x-0.5"
          />
        </a>
        <h1
          id="hero-title"
          className="mt-5 max-w-[880px] text-[40px]/[44px] font-medium tracking-[-0.04em] text-balance sm:text-[60px]/[64px] lg:text-[72px]/[76px]"
        >
          {hero.title}
        </h1>
        <p className="text-ink/80 mt-5 max-w-[580px] text-[16px]/[26px] text-pretty sm:text-[18px]/7">
          {hero.lead}
        </p>
        <div className="mt-7 flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <LinkButton
            href={links.mainAction.href}
            variant="primary"
            size="lg"
            className="max-sm:w-full"
          >
            {links.mainAction.label}
          </LinkButton>
          <LinkButton
            href={links.selfHostAction.href}
            variant="secondary"
            size="lg"
            className="max-sm:w-full"
          >
            {links.selfHostAction.label}
          </LinkButton>
        </div>
      </Container>
      <div className="relative mt-16 flex min-h-0 flex-1 flex-col sm:mt-24">
        <div aria-hidden="true" className="ice-edge" />
        <Container className="relative flex min-h-0 flex-1 flex-col">
          <div className="animate-rise flex min-h-0 flex-1 flex-col [mask-image:linear-gradient(black_80%,transparent)] [animation-delay:140ms]">
            <Island component={HeroDemo} on="idle" />
          </div>
        </Container>
      </div>
    </section>
  );
}
