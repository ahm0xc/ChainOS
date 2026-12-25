import { PenNewSquareIcon } from "@solar-icons/react/outline/pen-new-square";

import { editUrlOf } from "../lib/page-links.ts";
import type { SidebarSection } from "../lib/sidebar.ts";
import { Pager } from "./pager.tsx";

export function PageEnd({ section, path }: { section: SidebarSection | undefined; path: string }) {
  return (
    <div className="page-end print:hidden">
      <a className="edit-link" href={editUrlOf(path)}>
        <PenNewSquareIcon aria-hidden="true" />
        Edit this page
      </a>
      <Pager section={section} path={path} />
    </div>
  );
}
