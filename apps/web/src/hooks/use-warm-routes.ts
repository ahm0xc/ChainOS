import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

const warmRoutePrefix = "/(app)/_shell/";

// These pages bring the plugin registry, the code editor or the charts with them,
// several hundred kilobytes each, so they wait until the light pages are in.
const heavyRoutePrefixes = [
  "/(app)/_shell/workflows",
  "/(app)/_shell/templates",
  "/(app)/_shell/review-templates",
  "/(app)/_shell/usage",
  "/(app)/_shell/p/$projectSlug/plugins",
  "/(app)/_shell/p/$projectSlug/storage",
];

const heavyDelayMs = 6000;

function isHeavy(routeId: string) {
  return heavyRoutePrefixes.some((prefix) => routeId.startsWith(prefix));
}

function savesData() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

// Page skeletons live in each page's chunk. A skeleton whose chunk is still
// downloading cannot show at once, so the chunks are fetched while the browser
// is idle and every later click finds its skeleton ready. The editor and the run
// page are the largest downloads and are left to load when a link to them is
// hovered or opened.
export function useWarmRoutes() {
  const router = useRouter();

  useEffect(() => {
    function warm(heavy: boolean) {
      for (const route of Object.values(router.routesById)) {
        if (route.id.startsWith(warmRoutePrefix) && isHeavy(route.id) === heavy) {
          void Promise.resolve(router.loadRouteChunk(route)).catch(() => undefined);
        }
      }
    }
    const timers: number[] = [];
    function warmLight() {
      warm(false);
      if (!savesData()) timers.push(window.setTimeout(() => warm(true), heavyDelayMs));
    }
    if (typeof window.requestIdleCallback !== "function") {
      timers.push(window.setTimeout(warmLight, 1500));
      return () => timers.forEach((timer) => window.clearTimeout(timer));
    }
    const handle = window.requestIdleCallback(warmLight, { timeout: 4000 });
    return () => {
      window.cancelIdleCallback(handle);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [router]);
}
