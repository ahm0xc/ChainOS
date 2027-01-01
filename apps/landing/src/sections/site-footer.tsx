import { Island } from "@hamur/adapter-react";
import { ArrowUpIcon } from "@solar-icons/react/outline/arrow-up";

import { AppLink } from "../components/app-link.tsx";
import { DiscordIcon, GithubIcon } from "../components/brand-icons.tsx";
import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { footer, links } from "../content.ts";
import FooterMascot from "../islands/footer-mascot.tsx";
import { ChainosMark } from "./chainos-mark.tsx";

const link = "text-muted hover:text-ink text-[13px]/5 transition-colors";

export function SiteFooter() {
  return (
    <footer className="bg-page relative">
      <div className="footer-horizon" />
      <Container className="relative">
        <div className="relative grid grid-cols-2 gap-x-10 gap-y-12 pt-14 pb-14 sm:pt-20 sm:pb-20 md:grid-cols-[minmax(0,1fr)_160px_160px]">
          <div className="max-md:col-span-2">
            <AppLink
              href="/#top"
              className="inline-flex items-center gap-2 text-[19px] font-medium tracking-[-0.02em]"
            >
              <ChainosMark />
              ChainOS
            </AppLink>
            <p className="text-muted mt-5 max-w-[340px] text-[14px]/6 text-pretty">{footer.line}</p>
            <div className="mt-6">
              <LinkButton href={links.mainAction.href} variant="primary" size="lg">
                {links.mainAction.label}
              </LinkButton>
            </div>
          </div>
          {footer.columns.map((column) => (
            <div key={column.title}>
              <h3 className="text-[13px]/5 font-medium">{column.title}</h3>
              <ul className="mt-4 flex flex-col gap-3">
                {column.items.map((item) => (
                  <li key={item.label}>
                    <AppLink href={item.href} className={link}>
                      {item.label}
                    </AppLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="absolute bottom-0 left-0 size-[152px] translate-y-[23%] sm:size-[200px] lg:left-[calc(50%-200px)] lg:size-[300px]">
            <Island component={FooterMascot} on="visible" />
          </div>
        </div>
        <div className="text-muted flex flex-wrap items-center gap-x-6 gap-y-3 py-6 text-[12px]/5 shadow-[0_-0.5px_0_var(--color-line)]">
          <p className="text-soft">&copy; 2026 ChainOS</p>
          <p className="max-sm:order-last max-sm:w-full">{footer.legal}</p>
          <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-3">
            {footer.legalLinks.map((item) => (
              <AppLink key={item.label} href={item.href} className={link}>
                {item.label}
              </AppLink>
            ))}
            <a href={links.github.href} className={`${link} inline-flex items-center gap-1.5`}>
              <GithubIcon size={15} />
              GitHub
            </a>
            <a href={links.discord.href} className={`${link} inline-flex items-center gap-1.5`}>
              <DiscordIcon size={15} />
              Discord
            </a>
            <a href="#top" className={`${link} group inline-flex items-center gap-1.5`}>
              Back to top
              <ArrowUpIcon
                size={12}

                className="transition-transform duration-200 ease-out group-hover:-translate-y-0.5"
              />
            </a>
          </div>
        </div>
      </Container>
    </footer>
  );
}
