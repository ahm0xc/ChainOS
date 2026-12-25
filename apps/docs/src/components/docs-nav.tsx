import { useEffect, useRef } from "react";

import type { SidebarSection } from "../lib/sidebar.ts";
import { Sidebar } from "./sidebar.tsx";

function revealCurrentLink(menu: HTMLElement) {
  const link = menu.querySelector("[aria-current=page]")?.getBoundingClientRect();
  if (!link) return;
  const view = menu.getBoundingClientRect();
  if (link.top >= view.top && link.bottom <= view.bottom) return;
  menu.scrollTop += link.top - view.top - (menu.clientHeight - link.height) / 2;
}

export function DocsNav({ section, path }: { section: SidebarSection; path: string }) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (menuRef.current) revealCurrentLink(menuRef.current);
  }, [path]);

  return (
    <aside className="docs-nav print:hidden">
      <div className="docs-menu" ref={menuRef}>
        <Sidebar section={section} path={path} />
      </div>
    </aside>
  );
}
