import { AgentsSection } from "./sections/agents-section.tsx";
import { EditorSection } from "./sections/editor-section.tsx";
import { Hero } from "./sections/hero.tsx";
import { PluginsSection } from "./sections/plugins-section.tsx";
import { QuestionsSection } from "./sections/questions-section.tsx";
import { RunsSection } from "./sections/runs-section.tsx";
import { SelfHostSection } from "./sections/self-host-section.tsx";
import { SiteFooter } from "./sections/site-footer.tsx";
import { SiteNav } from "./sections/site-nav.tsx";

export default function App() {
  return (
    <>
      <SiteNav />
      <main id="top">
        <Hero />
        <PluginsSection />
        <EditorSection />
        <AgentsSection />
        <RunsSection />
        <SelfHostSection />
        <QuestionsSection />
      </main>
      <SiteFooter />
    </>
  );
}
