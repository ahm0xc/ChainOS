import type { RegisteredInstall } from "@repo/engine/registry";
import { setupOf } from "@repo/engine/setup";
import type { SetupNode, SetupPermission } from "@repo/engine/setup";
import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { SquareArrowRightUpIcon } from "@solar-icons/react/outline/square-arrow-right-up";
import { cn } from "cn";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "~/components/ui/code-block";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Markdown } from "~/components/ui/markdown";
import { Step, StepDescription, StepTitle, Steps } from "~/components/ui/steps";
import { setupGuideUrlOf } from "~/lib/plugins/setup-guide";

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button
      variant="secondary"
      size="sm"
      nativeButton={false}
      render={<a href={href} target="_blank" rel="noreferrer" />}
    >
      {children}
      <SquareArrowRightUpIcon data-icon="inline-end" />
    </Button>
  );
}

function PermissionList({ permissions }: { permissions: SetupPermission[] }) {
  if (permissions.some((permission) => permission.access)) {
    return (
      <ul className="border-edge-card bg-surface-field w-full rounded-[8px] border-[0.5px]">
        {permissions.map(({ name, access }) => (
          <li
            key={name}
            className="border-edge-row flex items-center justify-between gap-3 border-b-[0.5px] px-2.5 py-1.5 text-[12.5px]/[18px] last:border-b-0"
          >
            <span className="text-fg-primary min-w-0 font-medium break-words">{name}</span>
            <span className="text-fg-tertiary shrink-0">
              {access === "write" ? "Read and write" : "Read-only"}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  const names = permissions.map(({ name }) => name).join(", ");
  return (
    <CodeBlock size="sm">
      <CodeBlockContent wrap className="max-h-40 pe-10">
        {names}
      </CodeBlockContent>
      <CodeBlockActions>
        <CodeBlockCopyButton value={names} />
      </CodeBlockActions>
    </CodeBlock>
  );
}

function permissionsNoteOf(install: RegisteredInstall, nodes: SetupNode[] | undefined) {
  if (!install.setup.nodes) return null;
  return nodes
    ? "Only what the nodes in this workflow need."
    : `Everything ${install.plugin.name} nodes can use. Leave out what you don’t need.`;
}

export function SetupGuide({
  install,
  nodes,
  className,
}: {
  install: RegisteredInstall;
  nodes?: SetupNode[];
  className?: string;
}) {
  const { steps, permissions } = setupOf(install, nodes);
  const note = permissionsNoteOf(install, nodes);
  return (
    <div className={cn("flex min-w-0 flex-col items-start gap-4", className)}>
      <Steps className="w-full">
        {steps.map((step) => (
          <Step key={step.title}>
            <StepTitle>{step.title}</StepTitle>
            <StepDescription>
              <Markdown className="text-fg-tertiary">{step.body}</Markdown>
            </StepDescription>
            {step.showsPermissions && permissions.length > 0 ? (
              <>
                <PermissionList permissions={permissions} />
                {note ? <p className="text-fg-muted text-[12px]/4">{note}</p> : null}
              </>
            ) : null}
            {step.link ? <ExternalLink href={step.link.url}>{step.link.label}</ExternalLink> : null}
          </Step>
        ))}
      </Steps>
      <Button
        variant="link"
        size="xs"
        className="px-0"
        nativeButton={false}
        render={<a href={setupGuideUrlOf(install.setupGuide)} target="_blank" rel="noreferrer" />}
      >
        Read the full guide
        <SquareArrowRightUpIcon />
      </Button>
    </div>
  );
}

export function SetupGuideDisclosure({
  install,
  nodes,
  defaultOpen = false,
}: {
  install: RegisteredInstall;
  nodes?: SetupNode[];
  defaultOpen?: boolean;
}) {
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      className="border-edge-card bg-surface-well min-w-0 rounded-[10px] border-[0.5px]"
    >
      <CollapsibleTrigger className="group text-fg-primary focus-visible:outline-ring flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-left text-[13px]/5 font-medium tracking-[-0.01em] outline-none focus-visible:outline-2 focus-visible:outline-offset-2">
        How to set up {install.label}
        <AltArrowDownIcon className="text-fg-muted size-3.5 shrink-0 transition-transform duration-150 group-aria-expanded:rotate-180 motion-reduce:transition-none" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SetupGuide install={install} nodes={nodes} className="px-3 pt-1 pb-3" />
      </CollapsibleContent>
    </Collapsible>
  );
}
