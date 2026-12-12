import { ArrowRightIcon, StarIcon } from "@phosphor-icons/react";

import { CommandBox } from "../components/command-box.tsx";
import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { hero, links } from "../content.ts";
import { HeroDemo } from "./hero-demo.tsx";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative flex h-svh min-h-[720px] flex-col overflow-hidden pt-[88px] sm:pt-[120px]"
    >
      <Container className="animate-rise flex flex-col items-center text-center">
        <a
          href={hero.star.href}
          className="group bg-raised shadow-control text-soft hover:text-ink inline-flex h-7 max-w-full items-center gap-2 rounded-full pr-2.5 pl-3 text-[12.5px]/5 transition-colors"
        >
          <StarIcon
            size={12}
            weight="fill"
            className="text-code shrink-0 transition-transform duration-200 ease-out group-hover:scale-110"
          />
          <span className="truncate">{hero.star.label}</span>
          <ArrowRightIcon
            size={12}
            weight="bold"
            className="shrink-0 transition-transform duration-200 ease-out group-hover:translate-x-0.5"
          />
        </a>
        <h1
          id="hero-title"
          className="mt-5 max-w-[880px] text-[40px]/[44px] font-medium tracking-[-0.04em] text-balance sm:text-[60px]/[64px] lg:text-[72px]/[76px]"
        >
          {hero.title}
        </h1>
        <p className="text-muted mt-5 max-w-[580px] text-[16px]/[26px] text-pretty sm:text-[18px]/7">
          {hero.lead}
        </p>
        <div className="mt-7 flex w-full flex-col items-center justify-center gap-3 sm:flex-row max-sm:[&>a]:w-full">
          <LinkButton href={links.mainAction.href} variant="primary" size="lg">
            {links.mainAction.label}
          </LinkButton>
          <div className="w-full min-w-0 text-left sm:w-[440px]">
            <CommandBox command={hero.command} />
          </div>
        </div>
      </Container>
      <Container className="mt-8 flex min-h-0 flex-1 flex-col sm:mt-10">
        <div className="hero-frame animate-rise flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[16px] px-3 pt-3 [animation-delay:140ms] sm:px-10 sm:pt-8">
          <HeroDemo />
        </div>
      </Container>
    </section>
  );
}
