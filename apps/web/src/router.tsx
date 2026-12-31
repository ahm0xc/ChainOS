import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";

import { NotFound } from "./components/app/not-found";
import { createAppSessionCache } from "./lib/auth/app-session";
import { preloadOptions } from "./lib/router/preload";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  const appSession = createAppSessionCache();
  const queryClient = new QueryClient();

  const router = createTanStackRouter({
    routeTree,
    context: { appSession, queryClient },
    scrollRestoration: true,
    scrollToTopSelectors: ['[data-scroll-restoration-id="main"]'],
    ...preloadOptions,
    defaultPendingMs: 0,
    defaultPendingMinMs: 0,
    defaultGcTime: 30 * 60_000,
    defaultNotFoundComponent: NotFound,
    dehydrate: () => ({ appSession: appSession.dehydrate() }),
    hydrate: (dehydrated) => appSession.hydrate(dehydrated.appSession),
    Wrap: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });

  appSession.onAccountChange(() => void router.invalidate());

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
