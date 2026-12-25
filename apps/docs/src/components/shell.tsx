import type { ReactNode } from "react";

import type { SidebarSection } from "../lib/sidebar.ts";
import { Footer } from "./footer.tsx";
import { Header } from "./header.tsx";
import { SectionTabs } from "./section-tabs.tsx";

export function Shell({
  path,
  sidebar,
  aside,
  children,
}: {
  path: string;
  sidebar: SidebarSection[];
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <a className="skip-link" href="#_top">
        Skip to content
      </a>
      <Header path={path} sidebar={sidebar} />
      <SectionTabs path={path} />
      <div className="page-frame container">
        {aside}
        {children}
      </div>
      <Footer />
    </>
  );
}
