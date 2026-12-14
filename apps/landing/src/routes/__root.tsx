import { Outlet, createRootRoute } from "@tanstack/react-router";

import { NotFound } from "../components/not-found.tsx";
import { SiteFooter } from "../sections/site-footer.tsx";
import { SiteNav } from "../sections/site-nav.tsx";

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
});

function RootLayout() {
  return (
    <>
      <SiteNav />
      <Outlet />
      <SiteFooter />
    </>
  );
}
