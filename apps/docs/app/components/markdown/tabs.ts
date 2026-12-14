import type { ProseProps } from "@hamur/content/html";

import { escapeHtml } from "../../utils/html.ts";

const panel = /<div role="tabpanel" data-label="([^"]*)">/g;

function idOf(text: string) {
  let hash = 2166136261;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 16777619);
  return (hash >>> 0).toString(36);
}

export function tab({ label, children = "" }: ProseProps) {
  return `<div role="tabpanel" data-label="${escapeHtml(typeof label === "string" ? label : "")}">${children}</div>`;
}

export function tabs({ children = "" }: ProseProps) {
  const id = idOf(children);
  const labels: string[] = [];
  const panels = children.replace(panel, (_, label: string) => {
    const at = labels.push(label) - 1;
    return `<div id="tab-panel-${id}-${at}" aria-labelledby="tab-${id}-${at}" role="tabpanel"${at ? " hidden" : ""}>`;
  });
  const list = labels
    .map(
      (label, at) =>
        `<li role="presentation" class="tab"><a role="tab" href="#tab-panel-${id}-${at}" id="tab-${id}-${at}" aria-selected="${at === 0}" tabindex="${at ? -1 : 0}">${label}</a></li>`,
    )
    .join("");
  return `<div class="tabs"><div class="tablist-wrapper not-content"><ul role="tablist">${list}</ul></div>${panels}</div>`;
}
