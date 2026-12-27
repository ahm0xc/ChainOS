import { describe, expect, test } from "bun:test";

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";

import { discardPreloads, preloadOptions } from "./preload";

function routerWithCountedLoader() {
  const runs = { layout: 0, leaf: 0 };
  const rootRoute = createRootRoute();
  const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/" });
  const layoutRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/p/$projectSlug",
    loader: () => {
      runs.layout++;
      return null;
    },
  });
  const leafRoute = createRoute({
    getParentRoute: () => layoutRoute,
    path: "$workflowId",
    loader: () => {
      runs.leaf++;
      return null;
    },
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([homeRoute, layoutRoute.addChildren([leafRoute])]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
    isServer: false,
    origin: "http://localhost",
    ...preloadOptions,
  });

  return { router, runs };
}

const target = {
  to: "/p/$projectSlug/$workflowId",
  params: { projectSlug: "a", workflowId: "b" },
} as const;

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

describe("preloading a route and then opening it", () => {
  test("runs each loader once", async () => {
    const { router, runs } = routerWithCountedLoader();
    await router.load();

    await router.preloadRoute(target);
    await router.navigate(target);
    await settle();

    console.log(`loader runs after preload + navigate: leaf=${runs.leaf} layout=${runs.layout}`);
    expect(router.state.location.pathname).toBe("/p/a/b");
    expect(runs).toEqual({ layout: 1, leaf: 1 });
  });

  test("runs the loaders again when the preload was discarded", async () => {
    const { router, runs } = routerWithCountedLoader();
    await router.load();

    await router.preloadRoute(target);
    discardPreloads(router);
    await router.navigate(target);
    await settle();

    expect(runs).toEqual({ layout: 2, leaf: 2 });
  });

  test("keeps the open page when preloads are discarded", async () => {
    const { router, runs } = routerWithCountedLoader();
    await router.load();
    await router.navigate(target);
    await settle();

    discardPreloads(router);
    await settle();

    expect(router.state.matches.map((match) => match.status)).toEqual([
      "success",
      "success",
      "success",
    ]);
    expect(runs).toEqual({ layout: 1, leaf: 1 });
  });
});
