import { useRuntimeConfig } from "@hamur/adapter-html";
import { ContentRenderer } from "@hamur/content/html";

import { sectionOf, withSlash } from "../../lib/sections.ts";
import type { SidebarSection } from "../../lib/sidebar.ts";
import { caution, danger, note } from "../components/markdown/aside.ts";
import { codeBlock } from "../components/markdown/code-block.ts";
import { heading } from "../components/markdown/heading.ts";
import { tab, tabs } from "../components/markdown/tabs.ts";
import { pageTitle } from "../components/page-title.ts";
import { pager } from "../components/pager.ts";
import { toc } from "../components/toc.ts";
import { useDocPage } from "../utils/doc-page.ts";
import { usePageMeta } from "../utils/seo.ts";

export const meta = { rules: { prerender: true } };

const components = {
  "code-block": codeBlock,
  note,
  caution,
  danger,
  tabs,
  tab,
  ProseH2: heading("h2"),
  ProseH3: heading("h3"),
  ProseH4: heading("h4"),
  ProseH5: heading("h5"),
  ProseH6: heading("h6"),
};

export default function DocPage(): string {
  const page = useDocPage();
  if (!page) return "";
  const title = page.title ?? "";
  usePageMeta(title, page.description);
  const path = withSlash(page.path);
  const { sidebar } = useRuntimeConfig().public as { sidebar: SidebarSection[] };
  const section = sidebar.find((entry) => entry.label === sectionOf(path).label);
  const body = ContentRenderer({ value: page, components, tag: "div" });
  return `<div class="columns"><div class="main-column"><main lang="en" dir="ltr"><div class="panel">${pageTitle(title, page.description)}</div><div class="panel"><div class="prose">${body}</div>${pager(section, path)}</div></main></div><aside class="toc-column print:hidden">${toc(page.toc)}</aside></div>`;
}
