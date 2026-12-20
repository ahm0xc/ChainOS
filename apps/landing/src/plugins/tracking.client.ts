import { initTracking, trackPageview } from "@repo/tracking";
import { definePlugin } from "hamur/app";

export default definePlugin((app) => {
  initTracking({
    websiteId: import.meta.env.VITE_UMAMI_WEBSITE_ID || undefined,
    scriptUrl: import.meta.env.VITE_UMAMI_SCRIPT_URL || undefined,
  });

  let lastPath: string | undefined;

  function track() {
    const path = window.location.pathname;
    if (lastPath === path) return;
    lastPath = path;
    trackPageview({ path });
  }

  app.hooks.hook("app:mounted", track);
  app.hooks.hook("page:finish", track);
});
