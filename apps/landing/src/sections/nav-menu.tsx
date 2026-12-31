import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { BotIcon } from "@solar-icons/react/outline/bot";
import { ClockCircleIcon } from "@solar-icons/react/outline/clock-circle";
import { DocumentTextIcon } from "@solar-icons/react/outline/document-text";
import { HistoryIcon } from "@solar-icons/react/outline/history";
import { JusticeScaleIcon } from "@solar-icons/react/outline/justice-scale";
import { PlugIcon } from "@solar-icons/react/outline/plug";
import { QuestionCircleIcon } from "@solar-icons/react/outline/question-circle";
import { ServerIcon } from "@solar-icons/react/outline/server";
import { StructureIcon } from "@solar-icons/react/outline/structure";
import { WidgetIcon } from "@solar-icons/react/outline/widget";
import type { ReactNode } from "react";

import { AppLink } from "../components/app-link.tsx";
import { DiscordIcon, GithubIcon } from "../components/brand-icons.tsx";
import type { NavMenu } from "../content.ts";

const icons: Record<string, ReactNode> = {
  editor: <StructureIcon size={16} />,
  agents: <BotIcon size={16} />,
  plugins: <PlugIcon size={16} />,
  runs: <ClockCircleIcon size={16} />,
  templates: <WidgetIcon size={16} />,
  "self-host": <ServerIcon size={16} />,
  compare: <JusticeScaleIcon size={16} />,
  changelog: <HistoryIcon size={16} />,
  "self-host-guide": <DocumentTextIcon size={16} />,
  questions: <QuestionCircleIcon size={16} />,
  github: <GithubIcon size={15} />,
  discord: <DiscordIcon size={15} />,
};

export function NavDropdown({ menu }: { menu: NavMenu }) {
  const panelId = `nav-${menu.id}`;

  return (
    <li data-nav-item className="group/item">
      <button
        type="button"
        aria-expanded="false"
        aria-controls={panelId}
        className="text-ink/80 hover:text-ink group-data-open/item:text-ink flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px]/5 transition-colors"
      >
        {menu.label}
        <AltArrowDownIcon
          size={12}
          className="transition-transform duration-200 ease-out group-data-open/item:rotate-180"
        />
      </button>
      <div
        id={panelId}
        data-nav-panel
        className="nav-surface nav-panel text-page absolute top-full left-0 w-[480px] pt-2 lg:w-[580px]"
      >
        <div className="overflow-hidden rounded-[14px]">
          <div data-nav-content className="nav-content relative p-1.5">
            <span
              data-nav-highlight
              aria-hidden="true"
              className="nav-highlight from-button-from to-button-to shadow-button pointer-events-none absolute top-0 left-0 rounded-[10px] bg-linear-to-b"
            />
            <ul className="grid grid-cols-2 gap-0.5">
              {menu.items.map((item) => (
                <li key={item.id}>
                  <AppLink
                    href={item.href}
                    className="group/link data-active:text-ink focus-visible:outline-page relative flex h-full gap-3 rounded-[10px] p-3 transition-colors duration-150"
                  >
                    <span className="text-paper-muted group-data-active/link:text-ink flex h-5 items-center transition-colors duration-150">
                      {icons[item.id]}
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-[13px]/5 font-medium">{item.label}</span>
                      <span className="text-paper-muted group-data-active/link:text-soft text-[13px]/5 transition-colors duration-150">
                        {item.body}
                      </span>
                    </span>
                  </AppLink>
                </li>
              ))}
            </ul>
            {menu.links.length > 0 ? (
              <ul className="border-paper-line mx-1.5 mt-1.5 flex gap-1 border-t-[0.5px] pt-1.5">
                {menu.links.map((item) => (
                  <li key={item.id}>
                    <AppLink
                      href={item.href}
                      className="text-paper-muted data-active:text-ink focus-visible:outline-page relative flex h-8 items-center gap-2 rounded-[10px] px-2.5 text-[13px]/5 transition-colors duration-150"
                    >
                      {icons[item.id]}
                      {item.label}
                    </AppLink>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

export function NavDisclosure({ menu }: { menu: NavMenu }) {
  return (
    <details name="mobile-nav" className="group/details">
      <summary className="text-ink/80 hover:text-ink flex h-11 cursor-pointer list-none items-center justify-between text-[15px] transition-colors">
        {menu.label}
        <AltArrowDownIcon
          size={14}
          className="text-muted transition-transform duration-200 ease-out group-open/details:rotate-180"
        />
      </summary>
      <ul className="pb-2">
        {[...menu.items, ...menu.links].map((item) => (
          <li key={item.id}>
            <AppLink
              href={item.href}
              className="text-muted hover:text-ink flex h-11 items-center gap-3 text-[15px] transition-colors"
            >
              {icons[item.id]}
              {item.label}
            </AppLink>
          </li>
        ))}
      </ul>
    </details>
  );
}
