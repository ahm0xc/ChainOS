import { useEffect } from "react";
import type { ReactNode } from "react";

import { initTracking, trackEvent, trackPageview } from "./index.ts";
import type { TrackingConfig } from "./index.ts";

export type TrackingProviderProps = TrackingConfig & {
  children?: ReactNode;
};

const tracking = { trackEvent, trackPageview };

export function TrackingProvider({
  children,
  endpoint,
  scriptUrl,
  allowLocal,
  enabled,
}: TrackingProviderProps) {
  useEffect(() => {
    initTracking({ endpoint, scriptUrl, allowLocal, enabled });
  }, [endpoint, scriptUrl, allowLocal, enabled]);

  return children;
}

export function useTracking() {
  return tracking;
}

export function usePageview(path?: string) {
  useEffect(() => {
    trackPageview(path === undefined ? {} : { path });
  }, [path]);
}
