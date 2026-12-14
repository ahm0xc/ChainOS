import { Link } from "@hamur/adapter-html";

import type { SidebarSection } from "../../lib/sidebar.ts";
import { escapeHtml } from "../utils/html.ts";

export function pager(section: SidebarSection | undefined, path: string) {
  const links = section?.groups.flatMap((group) => group.links) ?? [];
  const at = links.findIndex((link) => link.path === path);
  if (at === -1) return "";
  const prev = links[at - 1];
  const next = links[at + 1];
  if (!prev && !next) return "";
  const item = (
    link: { label: string; path: string },
    direction: string,
    rel: string,
    className?: string,
  ) =>
    Link({
      to: link.path,
      rel,
      ...(className ? { class: className } : {}),
      children: `<span class="direction">${direction}</span><span class="title">${escapeHtml(link.label)}</span>`,
    });
  return `<nav class="pager print:hidden" aria-label="Previous and next">${prev ? item(prev, "Previous", "prev") : "<span></span>"}${next ? item(next, "Next", "next", "next") : ""}</nav>`;
}
