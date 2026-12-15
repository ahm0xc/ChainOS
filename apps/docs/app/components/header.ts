import { Link } from "@hamur/adapter-html";

import { sectionIdOf, sections } from "../../lib/sections.ts";
import { logo } from "./logo.ts";
import { searchTrigger } from "./search-trigger.ts";
import { themeToggle } from "./theme-toggle.ts";

export function header(path: string) {
  const current = sectionIdOf(path);
  const tabs = sections
    .map((section) =>
      Link({
        to: section.path,
        "data-section": section.id,
        ...(section.id === current ? { "aria-current": "true" } : {}),
        children: section.label,
      }),
    )
    .join("");
  return `<div class="bar">${Link({ to: sections[0].path, class: "brand", children: `${logo()}<span>ChainOS</span>` })}<nav class="sections" aria-label="Docs versions" data-sections>${tabs}</nav><div class="links">${searchTrigger()}<a href="https://github.com/ahm0xc/ChainOS">GitHub</a>${themeToggle()}</div></div>`;
}
