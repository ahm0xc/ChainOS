import { Link } from "@hamur/adapter-html";

import type { SidebarSection } from "../../lib/sidebar.ts";
import { escapeHtml } from "../utils/html.ts";

export function sidebar(section: SidebarSection, path: string) {
  const groups = section.groups
    .map((group) => {
      const links = group.links
        .map(
          (link) =>
            `<li>${Link({ to: link.path, ...(link.path === path ? { "aria-current": "page" } : {}), children: escapeHtml(link.label) })}</li>`,
        )
        .join("");
      return `<div class="group"><p class="label">${escapeHtml(group.label)}</p><ul class="list nested">${links}</ul></div>`;
    })
    .join("");
  return `<nav class="sidebar" aria-label="${escapeHtml(section.label)} docs">${groups}</nav>`;
}
