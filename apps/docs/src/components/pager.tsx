import { Link } from "@hamur/adapter-react";

import type { SidebarSection } from "../lib/sidebar.ts";

interface PagerLink {
  label: string;
  path: string;
}

function PagerItem({
  link,
  direction,
  rel,
  className,
}: {
  link: PagerLink;
  direction: string;
  rel: string;
  className?: string;
}) {
  return (
    <Link to={link.path} rel={rel} className={className}>
      <span className="direction">{direction}</span>
      <span className="title">{link.label}</span>
    </Link>
  );
}

export function Pager({ section, path }: { section: SidebarSection | undefined; path: string }) {
  const links = section?.groups.flatMap((group) => group.links) ?? [];
  const at = links.findIndex((link) => link.path === path);
  if (at === -1) return null;
  const prev = links[at - 1];
  const next = links[at + 1];
  if (!prev && !next) return null;
  return (
    <nav className="pager print:hidden" aria-label="Previous and next">
      {prev ? <PagerItem link={prev} direction="Previous" rel="prev" /> : <span></span>}
      {next ? <PagerItem link={next} direction="Next" rel="next" className="next" /> : null}
    </nav>
  );
}
