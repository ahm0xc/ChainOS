import { CloseIcon } from "@solar-icons/react/outline/close";
import { HamburgerMenuIcon } from "@solar-icons/react/outline/hamburger-menu";
import { useEffect, useRef } from "react";

import { GithubIcon } from "../components/brand-icons.tsx";
import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, navWords } from "../content.ts";
import { newTabProps } from "../lib/utils.ts";
import { ChainosMark } from "./chainos-mark.tsx";

export function SiteNav() {
  const headerRef = useRef<HTMLElement>(null);

  const toggleRef = useRef<HTMLButtonElement>(null);

  function setMenuOpen(open: boolean) {
    headerRef.current?.toggleAttribute("data-menu-open", open);
    toggleRef.current?.setAttribute("aria-expanded", String(open));
  }

  useEffect(() => {
    function onScroll() {
      headerRef.current?.toggleAttribute("data-scrolled", window.scrollY > 24);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <header
      ref={headerRef}
      className="group data-menu-open:bg-page data-scrolled:bg-page/80 fixed inset-x-0 top-0 z-50 transition-colors duration-300 data-menu-open:shadow-[0_0.5px_0_var(--color-line)] data-scrolled:shadow-[0_0.5px_0_var(--color-line)] data-scrolled:backdrop-blur-md"
    >
      <a
        href="#top"
        className="bg-ink text-page sr-only rounded-md px-3 py-2 text-[13px] focus:not-sr-only focus:absolute focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <Container className="flex h-[72px] items-center gap-10">
        <a
          href="/#top"
          className="flex items-center gap-2 text-[19px] font-medium tracking-[-0.02em]"
        >
          <ChainosMark />
          ChainOS
        </a>
        <nav aria-label="Main" className="hidden items-center gap-8 md:flex">
          {navWords.map((word) => (
            <a
              key={word.label}
              href={word.href}
              {...newTabProps(word.href)}
              className="text-ink/80 hover:text-ink text-[13px]/5 transition-colors"
            >
              {word.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <a
            href={links.github.href}
            className="text-ink/80 hover:text-ink hidden items-center gap-1.5 text-[13px]/5 transition-colors sm:flex"
          >
            <GithubIcon size={16} />
            GitHub
          </a>
          <LinkButton href={links.mainAction.href} className="max-md:hidden">
            {links.mainAction.label}
          </LinkButton>
          <button
            ref={toggleRef}
            type="button"
            aria-label="Menu"
            aria-expanded="false"
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen(!headerRef.current?.hasAttribute("data-menu-open"))}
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
            <a
              key={word.label}
              href={word.href}
              {...newTabProps(word.href)}
              onClick={() => setMenuOpen(false)}
              className="text-ink/80 hover:text-ink flex h-11 items-center text-[15px] transition-colors"
            >
              {word.label}
            </a>
          ))}
          <a
            href={links.github.href}
            className="text-ink/80 hover:text-ink flex h-11 items-center gap-2 text-[15px] transition-colors"
          >
            <GithubIcon size={16} />
            GitHub
          </a>
          <LinkButton href={links.mainAction.href} size="lg" className="mt-2">
            {links.mainAction.label}
          </LinkButton>
        </Container>
      </nav>
    </header>
  );
}
