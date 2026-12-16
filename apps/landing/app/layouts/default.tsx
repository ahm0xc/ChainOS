import { Island } from "@hamur/adapter-react";
import type { ReactNode } from "react";

import Tracking from "#app/islands/html/tracking";

import { SiteFooter } from "../sections/site-footer.tsx";
import { SiteNav } from "../sections/site-nav.tsx";

export default function DefaultLayout({ children }: { children?: ReactNode }) {
  return (
    <>
      <Island
        component={Tracking}
        props={{
          websiteId: import.meta.env.VITE_UMAMI_WEBSITE_ID,
          scriptUrl: import.meta.env.VITE_UMAMI_SCRIPT_URL,
        }}
        on="idle"
      />
      <SiteNav />
      {children}
      <SiteFooter />
    </>
  );
}
