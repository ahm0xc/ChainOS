import { useEffect } from "react";

import { Container } from "../components/container.tsx";
import { RichText } from "../components/rich-text.tsx";
import { legal } from "../legal.ts";
import type { LegalDocument } from "../legal.ts";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" });

export function LegalPage({ document: page }: { document: LegalDocument }) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${page.title} · ChainOS`;
    return () => {
      document.title = previous;
    };
  }, [page.title]);

  return (
    <main id="top" className="pt-32 pb-8 sm:pt-40">
      <Container>
        <header className="animate-rise pb-12 sm:pb-16">
          <h1 className="text-[34px]/10 font-medium tracking-[-0.025em] sm:text-[44px]/[52px]">
            {page.title}
          </h1>
          <p className="text-muted mt-4 max-w-[560px] text-[17px]/7 text-pretty">{page.lead}</p>
          <p className="text-muted mt-5 text-[13px]/5">
            {legal.updatedLabel}{" "}
            <time dateTime={page.updated} className="text-ink">
              {dateFormat.format(new Date(page.updated))}
            </time>
          </p>
        </header>
        <div className="grid gap-x-16 py-12 shadow-[0_-0.5px_0_var(--color-line)] sm:py-16 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav
            aria-label={legal.contentsLabel}
            className="self-start max-lg:hidden lg:sticky lg:top-24"
          >
            <h2 className="text-[13px]/5 font-medium">{legal.contentsLabel}</h2>
            <ol className="mt-4 flex flex-col gap-2.5">
              {page.sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="text-muted hover:text-ink text-[13px]/5 transition-colors"
                  >
                    {section.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <article className="flex max-w-[660px] min-w-0 flex-col gap-12">
            {page.sections.map((section) => (
              <section key={section.id} id={section.id}>
                <h2 className="text-[20px]/7 font-medium tracking-[-0.02em] text-balance">
                  {section.title}
                </h2>
                <div className="mt-4 flex flex-col gap-4">
                  {section.blocks.map((block, index) =>
                    Array.isArray(block) ? (
                      <ul key={index} className="flex flex-col gap-2.5">
                        {block.map((item) => (
                          <li
                            key={item}
                            className="text-soft before:bg-faint relative pl-4 text-[15px]/6 text-pretty before:absolute before:top-[11px] before:left-0 before:size-1 before:rounded-full"
                          >
                            <RichText text={item} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p key={index} className="text-soft text-[15px]/6 text-pretty">
                        <RichText text={block} />
                      </p>
                    ),
                  )}
                </div>
              </section>
            ))}
          </article>
        </div>
      </Container>
    </main>
  );
}
