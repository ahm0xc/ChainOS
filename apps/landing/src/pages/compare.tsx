import { useHead } from "@hamur/adapter-react";

import { compare } from "../compare.ts";
import { AppLink } from "../components/app-link.tsx";
import { Container } from "../components/container.tsx";
import { CompareLegend, CompareTable } from "../sections/compare-table.tsx";

export default function ComparePage() {
  useHead({
    title: "ChainOS vs n8n vs Zapier · ChainOS",
    meta: [{ name: "description", content: compare.lead }],
  });

  return (
    <main id="top" className="pt-32 pb-16 sm:pt-40 sm:pb-24">
      <Container className="relative z-10">
        <header className="animate-rise pb-30 lg:pb-12">
          <h1 className="max-w-[640px] text-[34px]/10 font-medium tracking-[-0.025em] text-balance sm:text-[44px]/[52px]">
            {compare.title}
          </h1>
          <p className="text-ink/80 mt-4 max-w-[560px] text-[17px]/7 text-pretty">{compare.lead}</p>
        </header>
      </Container>
      <div className="relative">
        <div aria-hidden="true" className="ice-under" />
        <Container className="relative">
          <div className="animate-rise [animation-delay:140ms]">
            <CompareTable />
            <div className="mt-5">
              <CompareLegend />
            </div>
            <p className="text-muted mt-6 max-w-[720px] text-[13px]/5 text-pretty">
              {compare.footnote}
            </p>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
              {compare.sources.map((source) => (
                <li key={source.href}>
                  <AppLink
                    href={source.href}
                    className="text-soft hover:text-ink text-[13px]/5 underline underline-offset-2 transition-colors"
                  >
                    {source.label}
                  </AppLink>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </div>
    </main>
  );
}
