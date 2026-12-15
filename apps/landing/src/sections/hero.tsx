import { StarIcon as StarBoldIcon } from "@solar-icons/react/bold/star";
import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { hero, links } from "../content.ts";
import { HeroDemo } from "./hero-demo.tsx";

function DemoArrow() {
  return (
    <svg
      aria-hidden="true"
      width="38"
      height="26"
      viewBox="0 0 38 26"
      fill="none"
      className="text-faint shrink-0"
    >
      <path
        d="M36 4C32 12 23 18 9 20.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M17 13.5 9 20.5 16.5 23"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Hero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative flex h-svh min-h-[720px] flex-col overflow-hidden pt-[88px] sm:pt-[120px]"
    >
      <Container className="animate-rise flex flex-col items-start text-left">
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
        <p className="text-muted mt-5 max-w-[580px] text-[16px]/[26px] text-pretty sm:text-[18px]/7">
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
          <div className="relative max-sm:w-full">
            <button
              type="button"
              disabled
              title={links.demo.note}
              className="border-line text-faint inline-flex h-9 cursor-not-allowed items-center justify-center gap-1.5 rounded-md border border-dashed px-4 text-[13px]/5 font-medium tracking-[-0.01em] select-none max-sm:w-full"
            >
              {links.demo.label}
            </button>
            <span className="pointer-events-none absolute top-1/2 left-full ml-2 hidden -translate-y-1/2 items-center gap-1.5 md:flex">
              <DemoArrow />
              <span className="font-hand text-soft -rotate-[4deg] text-[21px]/5 whitespace-nowrap">
                {links.demo.note}
              </span>
            </span>
            <span className="font-hand text-muted absolute top-full left-1/2 mt-0.5 block -translate-x-1/2 -rotate-2 text-[19px]/5 whitespace-nowrap md:hidden">
              ({links.demo.note})
            </span>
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
