import { GithubLogoIcon } from "@phosphor-icons/react";

import { Container } from "../components/container.tsx";
import { footer, links } from "../content.ts";
import { ChainosMark } from "./chainos-mark.tsx";

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden pt-16 sm:pt-24">
      <div className="bg-horizon absolute inset-x-0 bottom-0 h-[420px]" />
      <div className="horizon-glow bottom-[30px]" />
      <div className="horizon-ground bottom-[110px]" />
      <Container className="relative z-10">
        <div className="grid grid-cols-2 gap-x-10 gap-y-12 md:grid-cols-[minmax(0,1fr)_180px_180px]">
          <div className="max-md:col-span-2">
            <a
              href="#top"
              className="flex items-center gap-2 text-[19px] font-medium tracking-[-0.02em]"
            >
              <ChainosMark />
              Chainos
            </a>
            <p className="text-muted mt-5 max-w-[300px] text-[14px]/6">{footer.line}</p>
          </div>
          {footer.columns.map((column) => (
            <div key={column.title}>
              <h3 className="text-[13px]/5 font-medium">{column.title}</h3>
              <ul className="mt-4 flex flex-col gap-3">
                {column.items.map((item) => (
                  <li key={item.label}>
                    <a
                      href={item.href}
                      className="text-muted hover:text-ink text-[13px]/5 transition-colors"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-44 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 pb-8 text-[12px]/5 sm:mt-[260px]">
          <p>{footer.legal}</p>
          <div className="flex items-center gap-5">
            <a href={links.github.href} aria-label="Chainos on GitHub">
              <GithubLogoIcon size={18} weight="fill" />
            </a>
            <p>&copy; 2026 Chainos</p>
          </div>
        </div>
      </Container>
    </footer>
  );
}
