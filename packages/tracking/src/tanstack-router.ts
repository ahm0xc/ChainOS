import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { trackPageview } from "./index.ts";

export function useRouterPageviews() {
  const router = useRouter();
  const lastPath = useRef<string | undefined>(undefined);

  useEffect(() => {
    function track(path: string) {
      if (lastPath.current === path) return;
      lastPath.current = path;
      trackPageview({ path });
    }

    if (router.state.status === "idle") track(router.state.location.pathname);

    return router.subscribe("onResolved", ({ toLocation }) => track(toLocation.pathname));
  }, [router]);
}

export function RouterPageviews() {
  useRouterPageviews();
  return null;
}
