import { PluginLogo } from "~/components/app/plugin-logo";
import { Tray, TrayHeader, TrayPanel, TrayRow, TrayTitle } from "~/components/ui/tray";

import { pluginOf } from "./template-meta";
import type { PublicTemplate } from "./template-meta";

export function TemplateRequirements({
  requirements,
  notes,
}: {
  requirements: PublicTemplate["requirements"];
  notes: PublicTemplate["requirementNotes"];
}) {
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
                <li key={item.slot} className="flex items-start gap-3">
                  <PluginLogo plugin={pluginOf(item.plugin)} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
                      {item.label}
                    </span>
                    {notes.plugins[item.slot] ? (
                      <span className="text-fg-tertiary text-[12.5px]/[18px]">
                        {notes.plugins[item.slot]}
                      </span>
                    ) : null}
                  </div>
                </li>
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
