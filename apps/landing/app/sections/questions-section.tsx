import { AddIcon } from "@solar-icons/react/outline/add";
import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";

import { Container } from "../components/container.tsx";
import { links, questions } from "../content.ts";

export function QuestionsSection() {
  return (
    <section id="questions" aria-labelledby="questions-title" className="py-16 sm:py-24">
      <Container className="grid items-start gap-x-16 gap-y-10 lg:grid-cols-[400px_minmax(0,1fr)]">
        <div>
          <h2
            id="questions-title"
            className="max-w-[320px] text-[30px]/9 font-medium tracking-[-0.025em] sm:text-[38px]/[44px]"
          >
            {questions.title}
          </h2>
          <p className="text-muted mt-4 max-w-[340px] text-[15px]/6">{questions.lead}</p>
          <a
            href={links.github.href}
            className="mt-5 inline-flex items-center gap-1.5 text-[13px]/5 font-medium hover:underline"
          >
            {links.github.label}
            <ArrowRightIcon size={13} />
          </a>
        </div>
        <div className="shadow-[0_-0.5px_0_var(--color-line)]">
          {questions.items.map((item, index) => (
            <details
              key={item.question}
              name="questions"
              open={index === 0}
              className="group shadow-[0_0.5px_0_var(--color-line)]"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[16px]/6 font-medium tracking-[-0.01em]">
                {item.question}
                <AddIcon
                  size={14}

                  className="text-muted shrink-0 transition-transform duration-200 ease-out group-open:rotate-45"
                />
              </summary>
              <p className="text-muted max-w-[560px] pb-6 text-[14px]/6">{item.answer}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
