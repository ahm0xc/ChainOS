import type { AnyRouter } from "@tanstack/react-router";

import type { FileRoutesById } from "~/routeTree.gen";

export const layoutStaleTime = 30_000;

export const layoutRouteIds = [
  "/(app)/_shell",
  "/(app)/_shell/p/$projectSlug",
] as const satisfies readonly (keyof FileRoutesById)[];

const keptRouteIds: ReadonlySet<string> = new Set(layoutRouteIds);

// A filter only spares a match that is also still fresh, so this depends on the
// layout routes setting `staleTime: layoutStaleTime`. It excludes the layouts
// rather than naming the open page so that preloaded sibling pages are refreshed too.
export function invalidatePage(router: AnyRouter) {
  return router.invalidate({ filter: (match) => !keptRouteIds.has(match.routeId) });
}
