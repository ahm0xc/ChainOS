import { Outlet, useHead } from "@hamur/adapter-react";

import tracking from "./scripts/tracking.ts?script";
import { SiteFooter } from "./sections/site-footer.tsx";
import { SiteNav } from "./sections/site-nav.tsx";

import "./index.css";

export default function App() {
  useHead({ script: [tracking] });
  return (
    <>
      <SiteNav />
      <hamur-partial name="main">
        <Outlet />
      </hamur-partial>
      <SiteFooter />
    </>
  );
}
