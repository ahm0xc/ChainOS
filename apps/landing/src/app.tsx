import { Outlet } from "@hamur/adapter-react";

import { SiteFooter } from "./sections/site-footer.tsx";
import { SiteNav } from "./sections/site-nav.tsx";

import "./index.css";

export default function App() {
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
