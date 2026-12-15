import { GithubLogoIcon } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, navWords } from "../content.ts";
import { ChainosMark } from "./chainos-mark.tsx";

export function SiteNav() {
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function onScroll() {
      headerRef.current?.toggleAttribute("data-scrolled", window.scrollY > 24);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      ref={headerRef}
      className="data-scrolled:bg-page/80 fixed inset-x-0 top-0 z-50 transition-colors duration-300 data-scrolled:shadow-[0_0.5px_0_var(--color-line)] data-scrolled:backdrop-blur-md"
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
            <GithubLogoIcon size={16} weight="fill" />
            GitHub
          </a>
          <LinkButton href={links.mainAction.href}>{links.mainAction.label}</LinkButton>
        </div>
      </Container>
    </header>
  );
}
