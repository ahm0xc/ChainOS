import { Island, useData, useHead } from "@hamur/adapter-react";
import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";
import { read } from "hamur/app";
import type { ReadContext } from "hamur/app";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import TemplateDirectory from "../islands/template-directory.tsx";
import { fetchTemplateCards, templates } from "../templates.ts";

async function loadTemplateCards(_input: undefined, { signal }: ReadContext) {
  return fetchTemplateCards(signal).catch(() => []);
}

export const reads = { cards: read(loadTemplateCards) };

export default function TemplatesPage() {
  const { cards } = useData(reads);
  useHead({
    title: "Templates · ChainOS",
    meta: [{ name: "description", content: templates.lead }],
  });

  return (
    <main id="top" className="relative pt-32 pb-16 sm:pt-40 sm:pb-24">
      <div aria-hidden="true" className="ice-slope" />
      <Container className="relative">
        <header className="animate-rise pb-10 sm:pb-12">
          <h1 className="text-[34px]/10 font-medium tracking-[-0.025em] sm:text-[44px]/[52px]">
            {templates.title}
          </h1>
          <p className="text-ink/80 mt-4 max-w-[560px] text-[17px]/7 text-pretty">
            {templates.lead}
          </p>
          <a
            href={templates.docsLink.href}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center gap-1.5 text-[13px]/5 font-medium hover:underline"
          >
            {templates.docsLink.label}
            <ArrowRightIcon size={13} />
          </a>
        </header>
        <div className="animate-rise [animation-delay:140ms]">
          <Island component={TemplateDirectory} props={{ initialCards: [...cards] }} />
          <section
            aria-labelledby="share-template-title"
            className="bg-page mt-10 flex flex-col gap-6 rounded-[14px] p-6 shadow-[0_0_0_0.5px_var(--color-line)] sm:p-7 lg:flex-row lg:items-center lg:justify-between lg:gap-10"
          >
            <div>
              <h2
                id="share-template-title"
                className="text-[15px]/6 font-medium tracking-[-0.01em]"
              >
                {templates.share.title}
              </h2>
              <p className="text-muted mt-2 max-w-[560px] text-[14px]/6 text-pretty">
                {templates.share.body}
              </p>
            </div>
            <LinkButton href={templates.share.action.href} size="lg">
              {templates.share.action.label}
            </LinkButton>
          </section>
        </div>
      </Container>
    </main>
  );
}
