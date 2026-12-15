import { escapeHtml } from "../utils/html.ts";

export function pageTitle(title: string, description?: string) {
  const lead = description ? `<p class="lead">${escapeHtml(description)}</p>` : "";
  return `<div class="page-title"><h1 id="_top">${escapeHtml(title)}</h1>${lead}</div>`;
}
