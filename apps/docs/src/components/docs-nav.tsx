import { useEffect, useState } from "react";

import caretDown from "../assets/caret-down.svg?raw";
import type { SidebarSection } from "../lib/sidebar.ts";
import { Icon } from "./icon.tsx";
import { Sidebar } from "./sidebar.tsx";

export function DocsNav({ section, path }: { section: SidebarSection; path: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [path]);

  return (
    <aside className="docs-nav print:hidden" data-docs-nav data-open={open ? "" : undefined}>
      <button
        className="menu-toggle"
        type="button"
        aria-expanded={open}
        aria-controls="docs-menu"
        onClick={() => setOpen((value) => !value)}
      >
        {section.label} menu
        <Icon svg={caretDown} className="menu-caret" />
      </button>
      <div className="docs-menu" id="docs-menu">
        <Sidebar section={section} path={path} />
      </div>
    </aside>
  );
}
