import { Link } from "@hamur/adapter-react";

import type { SidebarSection } from "../lib/sidebar.ts";
import { PageIcon } from "./page-icon.tsx";

export function Sidebar({ section, path }: { section: SidebarSection; path: string }) {
  return (
    <nav className="sidebar" aria-label={`${section.label} docs`}>
      {section.groups.map((group) => (
        <div className="group" key={group.label}>
          <p className="label">{group.label}</p>
          <ul className="list">
            {group.links.map((link) => (
              <li key={link.path}>
                <Link to={link.path} aria-current={link.path === path ? "page" : undefined}>
                  <PageIcon path={link.path} />
                  <span className="link-label">{link.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
