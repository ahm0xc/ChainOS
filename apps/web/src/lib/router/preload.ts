import type { AnyRouter } from "@tanstack/react-router";

export const preloadOptions = {
  defaultPreload: "intent",
  defaultPreloadStaleTime: 5_000,
} as const;

export function discardPreloads(router: AnyRouter) {
  router.clearCache({ filter: (match) => match.preload });
}
