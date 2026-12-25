import { useRuntimeConfig } from "@hamur/adapter-react";
import { ContentRenderer } from "@hamur/content/react";

import { Caution, Danger, Note } from "../components/markdown/aside.tsx";
import { Card, Cards } from "../components/markdown/cards.tsx";
import { CodeBlock } from "../components/markdown/code-block.tsx";
import { heading } from "../components/markdown/heading.tsx";
import { Step, Steps } from "../components/markdown/steps.tsx";
import { Tab, Tabs } from "../components/markdown/tabs.tsx";
import { PageEnd } from "../components/page-end.tsx";
import { PageTitle } from "../components/page-title.tsx";
import { Toc } from "../components/toc.tsx";
import { sectionOf, withSlash } from "../lib/sections.ts";
import type { SidebarSection } from "../lib/sidebar.ts";
import { useDocPage } from "../utils/doc-page.ts";
import { usePageMeta } from "../utils/seo.ts";

export const meta = { rules: { prerender: true } };

const components = {
  "code-block": CodeBlock,
  note: Note,
  caution: Caution,
  danger: Danger,
  cards: Cards,
  card: Card,
  steps: Steps,
  step: Step,
  tabs: Tabs,
  tab: Tab,
  ProseH2: heading("h2"),
  ProseH3: heading("h3"),
  ProseH4: heading("h4"),
  ProseH5: heading("h5"),
  ProseH6: heading("h6"),
};

export default function DocPage() {
  const page = useDocPage();
  usePageMeta(page?.title ?? "", page?.description);
  if (!page) return null;
  const path = withSlash(page.path);
  const { sidebar } = useRuntimeConfig().public as { sidebar: SidebarSection[] };
  const section = sidebar.find((entry) => entry.label === sectionOf(path).label);
  const group = section?.groups.find((entry) => entry.links.some((link) => link.path === path));
  return (
    <div className={page.toc.length ? "columns with-toc" : "columns"}>
      <main className="main-column" lang="en" dir="ltr">
        <PageTitle
          title={page.title ?? ""}
          description={page.description}
          group={group?.label}
          path={path}
        />
        <div className="prose">
          <ContentRenderer value={page} components={components} tag="div" />
        </div>
        <PageEnd section={section} path={path} />
      </main>
      {page.toc.length ? (
        <aside className="toc-column print:hidden">
          <Toc key={path} links={page.toc} />
        </aside>
      ) : null}
    </div>
  );
}
