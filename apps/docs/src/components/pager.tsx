import { Link } from "@hamur/adapter-react";
import { AltArrowLeftIcon } from "@solar-icons/react/outline/alt-arrow-left";
import { AltArrowRightIcon } from "@solar-icons/react/outline/alt-arrow-right";

import type { SidebarSection } from "../lib/sidebar.ts";

export function Pager({ section, path }: { section: SidebarSection | undefined; path: string }) {
  const links = section?.groups.flatMap((group) => group.links) ?? [];
  const at = links.findIndex((link) => link.path === path);
  if (at === -1) return null;
  const prev = links[at - 1];
  const next = links[at + 1];
  if (!prev && !next) return null;
  return (
    <nav className="pager" aria-label="Previous and next">
      {prev ? (
        <Link to={prev.path} rel="prev">
          <span className="direction">
            <AltArrowLeftIcon aria-hidden="true" />
            Previous
          </span>
          <span className="title">{prev.label}</span>
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}
      {next ? (
        <Link to={next.path} rel="next" className="next">
          <span className="direction">
            Next
            <AltArrowRightIcon aria-hidden="true" />
          </span>
          <span className="title">{next.label}</span>
        </Link>
      ) : null}
    </nav>
  );
}
