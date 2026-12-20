import { Island } from "@hamur/adapter-react";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { HamburgerMenuIcon } from "@solar-icons/react/outline/hamburger-menu";

import SiteNavBehavior from "#app/islands/html/site-nav";

import { AppLink } from "../components/app-link.tsx";
import { GithubIcon } from "../components/brand-icons.tsx";
import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, navWords } from "../content.ts";
import { ChainosMark } from "./chainos-mark.tsx";

export function SiteNav() {
  return (
    <header className="group data-menu-open:bg-page data-scrolled:bg-page/80 fixed inset-x-0 top-0 z-50 transition-colors duration-300 data-menu-open:shadow-[0_0.5px_0_var(--color-line)] data-scrolled:shadow-[0_0.5px_0_var(--color-line)] data-scrolled:backdrop-blur-md">
      <Island component={SiteNavBehavior} />
      <a
        href="#top"
        className="bg-ink text-page sr-only rounded-md px-3 py-2 text-[13px] focus:not-sr-only focus:absolute focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <Container className="flex h-[72px] items-center gap-10">
        <AppLink
          href="/#top"
          className="flex items-center gap-2 text-[19px] font-medium tracking-[-0.02em]"
        >
          <ChainosMark />
          ChainOS
        </AppLink>
        <nav aria-label="Main" className="hidden items-center gap-8 md:flex">
          {navWords.map((word) => (
            <AppLink
              key={word.label}
              href={word.href}
              className="text-ink/80 hover:text-ink text-[13px]/5 transition-colors"
            >
              {word.label}
            </AppLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <LinkButton href={links.starAction.href} variant="secondary" className="max-md:hidden">
            <GithubIcon size={14} className="shrink-0" />
            {links.starAction.label}
          </LinkButton>
          <LinkButton href={links.navAction.href} variant="primary" className="max-md:hidden">
            {links.navAction.label}
          </LinkButton>
          <button
            data-menu-toggle
            type="button"
            aria-label="Menu"
            aria-expanded="false"
            aria-controls="mobile-menu"
            className="bg-raised text-ink shadow-control hover:bg-line flex size-8 items-center justify-center rounded-md text-[18px] transition-[background-color,transform] duration-150 ease-out active:scale-[0.97] md:hidden"
          >
            <HamburgerMenuIcon className="group-data-menu-open:hidden" />
            <CloseIcon className="hidden group-data-menu-open:block" />
          </button>
        </div>
      </Container>
      <nav
        id="mobile-menu"
        aria-label="Mobile"
        className="border-line/60 hidden border-t group-data-menu-open:block md:hidden"
      >
        <Container className="flex flex-col py-3">
          {navWords.map((word) => (
            <AppLink
              key={word.label}
              href={word.href}
              className="text-ink/80 hover:text-ink flex h-11 items-center text-[15px] transition-colors"
            >
              {word.label}
            </AppLink>
          ))}
          <LinkButton href={links.navAction.href} variant="primary" size="lg" className="mt-2">
            {links.navAction.label}
          </LinkButton>
          <LinkButton href={links.starAction.href} variant="secondary" size="lg" className="mt-2">
            <GithubIcon size={14} className="shrink-0" />
            {links.starAction.label}
          </LinkButton>
        </Container>
      </nav>
    </header>
  );
}
