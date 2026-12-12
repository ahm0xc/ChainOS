import { ArrowRightIcon } from "@phosphor-icons/react";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, selfHost } from "../content.ts";

function CommandLine({ command }: { command: string }) {
  const [program, ...rest] = command.split(" ");
  return (
    <code className="min-w-0 font-mono text-[13px]/6 break-words">
      <span className="text-faint select-none">$ </span>
      <span className="text-code">{program}</span>
      <span className="text-soft"> {rest.join(" ")}</span>
    </code>
  );
}

export function SelfHostSection() {
  return (
    <section id="self-host" aria-labelledby="self-host-title" className="py-16 sm:py-24">
      <Container className="grid items-start gap-x-16 gap-y-10 lg:grid-cols-[400px_minmax(0,1fr)]">
        <div>
          <h2
            id="self-host-title"
            className="text-[26px]/8 font-medium tracking-[-0.02em] sm:text-[32px]/10"
          >
            {selfHost.title}
          </h2>
          <p className="text-muted mt-5 text-[17px]/7 sm:text-[19px]/7">{selfHost.lead}</p>
          <div className="mt-7">
            <LinkButton href={links.github.href}>
              {links.github.label}
              <ArrowRightIcon size={13} weight="bold" />
            </LinkButton>
          </div>
        </div>
        <div className="lg:pt-1.5">
          <p className="font-mono text-[13px]/6">
            <span className="text-code">you@server</span>
            <span className="text-muted">:~/chainos</span>
          </p>
          <ol className="mt-4">
            {selfHost.commands.map((item) => (
              <li
                key={item.command}
                className="flex items-baseline justify-between gap-6 py-2.5 shadow-[0_0.5px_0_var(--color-line)]"
              >
                <CommandLine command={item.command} />
                <span className="text-ink decoration-faint shrink-0 text-[13px]/5 underline decoration-dotted underline-offset-4">
                  {item.step}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-muted mt-6 max-w-[560px] text-[14px]/[22px]">{selfHost.note}</p>
        </div>
      </Container>
    </section>
  );
}
