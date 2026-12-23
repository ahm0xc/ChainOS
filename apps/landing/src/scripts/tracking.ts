import { initTracking, trackPageview } from "@repo/tracking";

initTracking({
  websiteId: import.meta.env.VITE_UMAMI_WEBSITE_ID || undefined,
  scriptUrl: import.meta.env.VITE_UMAMI_SCRIPT_URL || undefined,
});

let lastPath: string | undefined;

export default function track() {
  const path = window.location.pathname;
  if (lastPath === path) return;
  lastPath = path;
  trackPageview({ path });
}
