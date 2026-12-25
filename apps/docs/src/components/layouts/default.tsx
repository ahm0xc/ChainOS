import { useRoute, useRuntimeConfig } from "@hamur/adapter-react";
import type { ReactNode } from "react";

import { sectionOf, withSlash } from "../../lib/sections.ts";
import type { SidebarSection } from "../../lib/sidebar.ts";
import { DocsNav } from "../docs-nav.tsx";
import { Shell } from "../shell.tsx";

import "../../styles/base.css";
import "../../styles/theme.css";
import "../../styles/layout.css";
import "../../styles/search.css";

export default function DefaultLayout({ children }: { children?: ReactNode }) {
  const { path } = useRoute();
  const section = sectionOf(path);
  const { sidebar } = useRuntimeConfig().public as { sidebar: SidebarSection[] };
  const nav = sidebar.find((entry) => entry.label === section.label);
  return (
    <Shell
      path={withSlash(path)}
      sidebar={sidebar}
      aside={nav ? <DocsNav section={nav} path={withSlash(path)} /> : null}
    >
      {children}
    </Shell>
  );
}
