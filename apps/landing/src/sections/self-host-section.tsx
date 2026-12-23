import { Island } from "@hamur/adapter-react";
import { ArrowRightIcon } from "@solar-icons/react/outline/arrow-right";

import { Container } from "../components/container.tsx";
import { LinkButton } from "../components/link-button.tsx";
import { links, selfHost } from "../content.ts";
import CopyButton from "../islands/copy-button.tsx";

function CommandLine({ command }: { command: string }) {
  const [program, ...rest] = command.split(" ");
  return (
    <code className="min-w-0 flex-1 truncate font-mono text-[13px]/6">
      <span className="text-faint select-none">$ </span>
      <span className="text-code">{program}</span>
      <span className="text-soft"> {rest.join(" ")}</span>
    </code>
  );
}

export function SelfHostSection() {
  return (
    <section id="self-host" aria-labelledby="self-host-title" className="py-16 sm:py-24">
      <Container className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-16 gap-y-10 lg:grid-cols-[400px_minmax(0,1fr)]">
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
              <ArrowRightIcon size={13} />
            </LinkButton>
          </div>
        </div>
        <div>
          <div className="bg-canvas shadow-window overflow-hidden rounded-[10px]">
            <p className="px-4 py-3 font-mono text-[12px]/5 shadow-[0_0.5px_0_var(--color-line)]">
              <span className="text-code">you@server</span>
              <span className="text-muted">:~/chainos</span>
            </p>
            <ol className="py-2">
              {selfHost.commands.map((item) => (
                <li key={item.command} className="flex items-center gap-4 py-1 pr-2 pl-4">
                  <span className="text-muted w-12 shrink-0 text-[12px]/5">{item.step}</span>
                  <CommandLine command={item.command} />
                  <Island
                    component={CopyButton}
                    props={{
                      text: item.command,
                      label: `Copy ${item.step.toLowerCase()} command`,
                    }}
                    on="visible"
                  />
                </li>
              ))}
            </ol>
          </div>
          <p className="text-muted mt-5 max-w-[560px] text-[14px]/[22px] text-pretty">
            {selfHost.note}
          </p>
        </div>
      </Container>
    </section>
  );
}
