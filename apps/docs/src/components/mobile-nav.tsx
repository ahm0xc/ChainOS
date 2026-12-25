import { AltArrowRightIcon } from "@solar-icons/react/outline/alt-arrow-right";

import { sectionOf, sections } from "../lib/sections.ts";
import type { SidebarSection } from "../lib/sidebar.ts";
import { SearchTrigger } from "./search-trigger.tsx";
import { SectionIcon } from "./section-icon.tsx";
import { Sidebar } from "./sidebar.tsx";
import { SocialLinks } from "./social-links.tsx";
import { ThemeToggle } from "./theme-toggle.tsx";

export function MobileNav({
  sidebar,
  path,
  open,
  onClose,
}: {
  sidebar: SidebarSection[];
  path: string;
  open: boolean;
  onClose: () => void;
}) {
  const current = sectionOf(path);
  return (
    <div className="mobile-nav" data-open={open ? "" : undefined} inert={!open}>
      <div className="mobile-nav-overlay" onClick={onClose} />
      <aside className="mobile-nav-drawer" id="mobile-nav">
        <div className="mobile-nav-head" onClick={onClose}>
          <SearchTrigger expanded />
        </div>
        <div className="mobile-nav-body">
          {sections.map((section) => {
            const nav = sidebar.find((entry) => entry.label === section.label);
            return nav ? (
              <details key={section.id} open={section === current}>
                <summary>
                  <SectionIcon id={section.id} />
                  {section.label}
                  <AltArrowRightIcon className="mobile-nav-caret" aria-hidden="true" />
                </summary>
                <Sidebar section={nav} path={path} />
              </details>
            ) : null;
          })}
        </div>
        <div className="mobile-nav-foot">
          <div className="social">
            <SocialLinks />
          </div>
          <ThemeToggle />
        </div>
      </aside>
    </div>
  );
}
