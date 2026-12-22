import { useRuntimeConfig } from "@hamur/adapter-react";
import { ContentRenderer } from "@hamur/content/react";

import { Caution, Danger, Note } from "../components/markdown/aside.tsx";
import { Card, Cards } from "../components/markdown/cards.tsx";
import { CodeBlock } from "../components/markdown/code-block.tsx";
import { heading } from "../components/markdown/heading.tsx";
import { Step, Steps } from "../components/markdown/steps.tsx";
import { Tab, Tabs } from "../components/markdown/tabs.tsx";
import { PageTitle } from "../components/page-title.tsx";
import { Pager } from "../components/pager.tsx";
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
  return (
    <div className="columns">
      <div className="main-column">
        <main lang="en" dir="ltr">
          <div className="panel">
            <PageTitle title={page.title ?? ""} description={page.description} />
          </div>
          <div className="panel">
            <div className="prose">
              <ContentRenderer value={page} components={components} tag="div" />
            </div>
            <Pager section={section} path={path} />
          </div>
        </main>
      </div>
      <aside className="toc-column print:hidden">
        <Toc links={page.toc} />
      </aside>
    </div>
  );
}
