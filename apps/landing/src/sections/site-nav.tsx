import { Island } from "@hamur/adapter-react";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { HamburgerMenuIcon } from "@solar-icons/react/outline/hamburger-menu";

import SiteNavBehavior from "#app/islands/html/site-nav";

import { AppLink } from "../components/app-link.tsx";
import { GithubIcon } from "../components/brand-icons.tsx";
import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, navLinks, navMenus } from "../content.ts";
import { ChainosMark } from "./chainos-mark.tsx";
import { NavDropdown, NavDisclosure } from "./nav-menu.tsx";

export function SiteNav() {
  return (
    <header className="group data-menu-open:bg-page data-scrolled:not-data-menu-open:bg-page/80 fixed inset-x-0 top-0 z-50 transition-colors duration-300 data-menu-open:shadow-[0_0.5px_0_var(--color-line)] data-scrolled:shadow-[0_0.5px_0_var(--color-line)] data-scrolled:backdrop-blur-md">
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
        <nav aria-label="Main" className="relative -ml-3 hidden md:block">
          <span
            data-nav-pill
            aria-hidden="true"
            className="nav-pill from-button-from to-button-to shadow-button pointer-events-none absolute top-0 left-0 h-8 rounded-md bg-linear-to-b"
          />
          <div
            data-nav-shell
            aria-hidden="true"
            className="nav-surface nav-shell bg-paper shadow-paper pointer-events-none absolute top-full left-0 mt-2 w-[480px] rounded-[14px] lg:w-[580px]"
          />
          <ul className="relative flex items-center gap-1">
            {navMenus.map((menu) => (
              <NavDropdown key={menu.id} menu={menu} />
            ))}
            {navLinks.map((item) => (
              <li key={item.label}>
                <AppLink
                  href={item.href}
                  className="text-ink/80 hover:text-ink flex h-8 items-center rounded-md px-3 text-[13px]/5 transition-colors"
                >
                  {item.label}
                </AppLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <LinkButton href={links.starAction.href} variant="secondary" className="max-lg:hidden">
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
        className="border-line/60 hidden max-h-[calc(100dvh-72px)] overflow-y-auto overscroll-contain border-t group-data-menu-open:block md:hidden"
      >
        <Container className="flex flex-col py-3">
          {navMenus.map((menu) => (
            <NavDisclosure key={menu.id} menu={menu} />
          ))}
          {navLinks.map((item) => (
            <AppLink
              key={item.label}
              href={item.href}
              className="text-ink/80 hover:text-ink flex h-11 items-center text-[15px] transition-colors"
            >
              {item.label}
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
