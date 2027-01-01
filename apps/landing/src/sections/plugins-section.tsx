import { Island } from "@hamur/adapter-react";

import { Container } from "../components/container.tsx";
import PluginGrid from "../islands/plugin-grid.tsx";

export function PluginsSection() {
  return (
    <section id="plugins" aria-labelledby="plugins-title" className="pt-10 pb-16 sm:pb-24">
      <Container>
        <p className="text-muted text-center text-[12px]/4 font-medium tracking-[0.08em] uppercase">
          Plugins that ship with ChainOS
        </p>
        <Island component={PluginGrid} on="visible" />
      </Container>
    </section>
  );
}
