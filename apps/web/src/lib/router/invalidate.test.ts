import { describe, expect, test } from "bun:test";

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";

import { invalidatePage, layoutRouteIds, layoutStaleTime } from "./invalidate";
import { preloadOptions } from "./preload";

function routerWithCountedLoaders(staleTime: number | undefined) {
  const runs = { shell: 0, project: 0, secrets: 0, storage: 0 };
  const rootRoute = createRootRoute();
  const outsideRoute = createRoute({ getParentRoute: () => rootRoute, path: "/" });
  const shellRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "(app)/_shell",
    staleTime,
    loader: () => {
      runs.shell++;
      return null;
    },
  });
  const projectRoute = createRoute({
    getParentRoute: () => shellRoute,
    path: "p/$projectSlug",
    staleTime,
    loader: () => {
      runs.project++;
      return null;
    },
  });
  const secretsRoute = createRoute({
    getParentRoute: () => projectRoute,
    path: "secrets",
    loader: () => {
      runs.secrets++;
      return null;
    },
  });
  const storageRoute = createRoute({
    getParentRoute: () => projectRoute,
    path: "storage",
    loader: () => {
      runs.storage++;
      return null;
    },
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      outsideRoute,
      shellRoute.addChildren([projectRoute.addChildren([secretsRoute, storageRoute])]),
    ]),
    history: createMemoryHistory({ initialEntries: ["/p/a/secrets"] }),
    isServer: false,
    origin: "http://localhost",
    ...preloadOptions,
  });

  return { router, runs, layoutIds: [shellRoute.id, projectRoute.id] };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

async function openSecrets(staleTime: number | undefined) {
  const setup = routerWithCountedLoaders(staleTime);
  await setup.router.load();
  await settle();
  expect(setup.runs).toEqual({ shell: 1, project: 1, secrets: 1, storage: 0 });
  setup.runs.shell = 0;
  setup.runs.project = 0;
  setup.runs.secrets = 0;
  return setup;
}

function total(runs: Record<string, number>) {
  return Object.values(runs).reduce((sum, count) => sum + count, 0);
}

const cases = [
  { label: "before (no staleTime on the layouts)", staleTime: undefined },
  { label: `after (layouts fresh for ${layoutStaleTime} ms)`, staleTime: layoutStaleTime },
] as const;

describe("the test router", () => {
  test("gives its layouts the ids the helper keeps", () => {
    expect(routerWithCountedLoaders(undefined).layoutIds).toEqual([...layoutRouteIds]);
  });
});

describe("invalidating after a mutation on a project page", () => {
  test("before: the helper alone still reloads the whole chain", async () => {
    const { router, runs } = await openSecrets(undefined);

    await invalidatePage(router);
    await settle();

    console.log(`${cases[0].label}: invalidatePage ran ${total(runs)} loaders`, runs);
    expect(runs).toEqual({ shell: 1, project: 1, secrets: 1, storage: 0 });
  });

  test("after: the helper reloads only the page", async () => {
    const { router, runs } = await openSecrets(layoutStaleTime);

    await invalidatePage(router);
    await settle();

    console.log(`${cases[1].label}: invalidatePage ran ${total(runs)} loaders`, runs);
    expect(runs).toEqual({ shell: 0, project: 0, secrets: 1, storage: 0 });
  });

  test("after: the helper also refreshes a preloaded sibling page", async () => {
    const { router, runs } = await openSecrets(layoutStaleTime);
    const storage = { to: "/p/$projectSlug/storage", params: { projectSlug: "a" } } as const;
    await router.preloadRoute(storage);
    expect(runs.storage).toBe(1);

    await invalidatePage(router);
    await router.navigate(storage);
    await settle();

    expect(runs).toEqual({ shell: 0, project: 0, secrets: 1, storage: 2 });
  });

  for (const { label, staleTime } of cases) {
    test(`${label}: a plain invalidate reloads the whole chain`, async () => {
      const { router, runs } = await openSecrets(staleTime);

      await router.invalidate();
      await settle();

      console.log(`${label}: router.invalidate ran ${total(runs)} loaders`, runs);
      expect(runs).toEqual({ shell: 1, project: 1, secrets: 1, storage: 0 });
    });
  }
});

describe("leaving the shell and coming back within the stale time", () => {
  async function leaveAndReturn(staleTime: number | undefined) {
    const { router, runs } = await openSecrets(staleTime);

    await router.navigate({ to: "/" });
    await settle();
    await router.navigate({ to: "/p/$projectSlug/secrets", params: { projectSlug: "a" } });
    await settle();

    expect(router.state.location.pathname).toBe("/p/a/secrets");
    return runs;
  }

  test("before: the shell and project loaders run again", async () => {
    const runs = await leaveAndReturn(undefined);

    console.log(`${cases[0].label}: leave and return ran ${total(runs)} loaders`, runs);
    expect(runs).toEqual({ shell: 1, project: 1, secrets: 1, storage: 0 });
  });

  test("after: only the page loader runs again", async () => {
    const runs = await leaveAndReturn(layoutStaleTime);

    console.log(`${cases[1].label}: leave and return ran ${total(runs)} loaders`, runs);
    expect(runs).toEqual({ shell: 0, project: 0, secrets: 1, storage: 0 });
  });
});
