import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

const shellRoutePrefix = "/(app)/_shell";

// Page skeletons live in each page's chunk. A skeleton whose chunk is still
// downloading cannot show at once, so the chunks are fetched while the browser
// is idle and every later click finds its skeleton ready.
export function useWarmRoutes() {
  const router = useRouter();

  useEffect(() => {
    function warm() {
      for (const route of Object.values(router.routesById)) {
        if (route.id.startsWith(shellRoutePrefix)) {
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
