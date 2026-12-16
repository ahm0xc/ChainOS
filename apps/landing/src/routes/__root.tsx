import { TrackingProvider } from "@repo/tracking/react";
import { RouterPageviews } from "@repo/tracking/tanstack-router";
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
    <TrackingProvider
      websiteId={import.meta.env.VITE_UMAMI_WEBSITE_ID}
      scriptUrl={import.meta.env.VITE_UMAMI_SCRIPT_URL}
    >
      <RouterPageviews />
      <SiteNav />
      <Outlet />
      <SiteFooter />
    </TrackingProvider>
  );
}
