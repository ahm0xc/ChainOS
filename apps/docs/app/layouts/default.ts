import { useRuntimeConfig } from "@hamur/adapter-html";
import type { HtmlProps } from "@hamur/adapter-html";

import { sectionOf, withSlash } from "../../lib/sections.ts";
import type { SidebarSection } from "../../lib/sidebar.ts";
import { icon } from "../components/icon.ts";
import { shell } from "../components/shell.ts";
import { sidebar } from "../components/sidebar.ts";
import caretDown from "../icons/caret-down.svg?raw";

import "../styles/base.css";
import "../styles/theme.css";
import "../styles/layout.css";
import "../styles/search.css";

export default function DefaultLayout({ route, children }: HtmlProps): string {
  const section = sectionOf(route.path);
  const { sidebar: sections } = useRuntimeConfig().public as { sidebar: SidebarSection[] };
  const nav = sections.find((entry) => entry.label === section.label);
  const aside = nav
    ? `<aside class="docs-nav print:hidden" data-docs-nav><button class="menu-toggle" type="button" aria-expanded="false" aria-controls="docs-menu">${section.label} menu${icon(caretDown, "menu-caret")}</button><div class="docs-menu" id="docs-menu">${sidebar(nav, withSlash(route.path))}</div></aside>`
    : "";
  return shell(route.path, children ?? "", aside);
}
