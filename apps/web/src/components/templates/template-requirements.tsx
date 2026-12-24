import type { WorkflowGraph } from "@repo/engine/graph";
import { installOf } from "@repo/engine/registry";

import { PluginLogo } from "~/components/app/plugin-logo";
import { SetupGuideDisclosure } from "~/components/app/setup-guide";
import { Tray, TrayHeader, TrayPanel, TrayRow, TrayTitle } from "~/components/ui/tray";
import { exampleValuesOf } from "~/lib/workflows/setup-tasks";

import { pluginOf } from "./template-meta";
import type { PublicTemplate } from "./template-meta";

function PluginRequirement({
  item,
  note,
  graph,
}: {
  item: PublicTemplate["requirements"]["plugins"][number];
  note: string | undefined;
  graph: WorkflowGraph;
}) {
  const install = installOf(item.plugin, item.type);
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <PluginLogo plugin={pluginOf(item.plugin)} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {item.label}
          </span>
          {note ? <span className="text-fg-tertiary text-[12.5px]/[18px]">{note}</span> : null}
        </div>
      </div>
      {install ? <SetupGuideDisclosure install={install} nodes={graph.nodes} /> : null}
    </li>
  );
}

export function TemplateRequirements({
  graph,
  requirements,
  notes,
}: {
  graph: WorkflowGraph;
  requirements: PublicTemplate["requirements"];
  notes: PublicTemplate["requirementNotes"];
}) {
  const examples = exampleValuesOf(graph.nodes);
  return (
    <Tray>
      <TrayHeader>
        <TrayTitle>Requirements</TrayTitle>
      </TrayHeader>
      <TrayPanel>
        <TrayRow>
          <p className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">Plugins</p>
          {requirements.plugins.length === 0 ? (
            <p className="text-fg-tertiary text-[13px]/5">This template does not need a plugin.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {requirements.plugins.map((item) => (
                <PluginRequirement
                  key={item.slot}
                  item={item}
                  note={notes.plugins[item.slot]}
                  graph={graph}
                />
              ))}
            </ul>
          )}
        </TrayRow>
        <TrayRow>
          <p className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">Secrets</p>
          {requirements.secrets.length === 0 ? (
            <p className="text-fg-tertiary text-[13px]/5">This template does not need a secret.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {requirements.secrets.map((name) => (
                <li key={name} className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-fg-primary font-mono text-[12.5px]/[18px]">{name}</span>
                  {notes.secrets[name] ? (
                    <span className="text-fg-tertiary text-[12.5px]/[18px]">
                      {notes.secrets[name]}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </TrayRow>
        {examples.length > 0 ? (
          <TrayRow>
            <p className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
              Values to fill in
            </p>
            <p className="text-fg-tertiary text-[13px]/5">
              ChainOS asks for these after you import the template.
            </p>
            <ul className="flex flex-col gap-1">
              {examples.map((example) => (
                <li key={example.id} className="text-fg-secondary text-[13px]/5">
                  {example.label}
                </li>
              ))}
            </ul>
          </TrayRow>
        ) : null}
        <TrayRow>
          <p className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
            Outside hosts
          </p>
          {requirements.hosts.length === 0 ? (
            <p className="text-fg-tertiary text-[13px]/5">
              This template does not call an outside host.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {requirements.hosts.map((host) => (
                <li key={host} className="text-fg-secondary font-mono text-[12.5px]/[18px]">
                  {host}
                </li>
              ))}
            </ul>
          )}
        </TrayRow>
        <TrayRow>
          <p className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">Code nodes</p>
          <p className="text-fg-tertiary text-[13px]/5">
            {requirements.codeNodeCount === 0
              ? "This template has no code nodes."
              : requirements.codeNodeCount === 1
                ? "This template has 1 code node."
                : `This template has ${requirements.codeNodeCount} code nodes.`}
          </p>
        </TrayRow>
      </TrayPanel>
    </Tray>
  );
}
