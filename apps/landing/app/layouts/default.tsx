import type { ReactNode } from "react";

import { SiteFooter } from "../sections/site-footer.tsx";
import { SiteNav } from "../sections/site-nav.tsx";

export default function DefaultLayout({ children }: { children?: ReactNode }) {
  return (
    <>
      <SiteNav />
      <main id="top">{children}</main>
      <SiteFooter />
    </>
  );
}
