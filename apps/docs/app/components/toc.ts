import type { TocLink } from "hamur/markdown";

import { escapeHtml } from "../utils/html.ts";

function item(link: TocLink): string {
  const nested = link.children.length
    ? `<ul class="nested">${link.children.map((child) => `<li><a href="#${escapeHtml(child.id)}">${escapeHtml(child.text)}</a></li>`).join("")}</ul>`
    : "";
  return `<li><a href="#${escapeHtml(link.id)}">${escapeHtml(link.text)}</a>${nested}</li>`;
}

export function toc(links: TocLink[]) {
  if (!links.length) return "";
  return `<nav class="toc" aria-labelledby="on-this-page"><p class="label" id="on-this-page">On this page</p><ul>${links.map(item).join("")}</ul></nav>`;
}
