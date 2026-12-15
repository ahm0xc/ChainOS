import type { HtmlChildren } from "@hamur/adapter-html";

import { header } from "./header.ts";

export function shell(path: string, children: string | HtmlChildren, aside = "") {
  return `<a class="skip-link" href="#_top">Skip to content</a><div class="${aside ? "shell wide" : "shell"}"><header class="site-header">${header(path)}</header><div class="page-frame">${aside}${children}</div></div>`;
}
