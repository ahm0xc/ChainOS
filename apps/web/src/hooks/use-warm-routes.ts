import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

const warmRoutePrefixes = ["/(app)/_shell", "/(app)/p/"];

// Page skeletons live in each page's chunk. A skeleton whose chunk is still
// downloading cannot show at once, so the chunks are fetched while the browser
// is idle and every later click finds its skeleton ready. The editor and the
// run page sit outside the shell layout but are opened from its tables.
export function useWarmRoutes() {
  const router = useRouter();

  useEffect(() => {
    function warm() {
      for (const route of Object.values(router.routesById)) {
        if (warmRoutePrefixes.some((prefix) => route.id.startsWith(prefix))) {
          void Promise.resolve(router.loadRouteChunk(route)).catch(() => undefined);
        }
      }
    }
    if (typeof window.requestIdleCallback !== "function") {
      const timer = window.setTimeout(warm, 1500);
      return () => window.clearTimeout(timer);
    }
    const handle = window.requestIdleCallback(warm, { timeout: 4000 });
    return () => window.cancelIdleCallback(handle);
  }, [router]);
}
