import { defineIsland } from "@hamur/adapter-html";
import { initTracking, trackPageview } from "@repo/tracking";

export default defineIsland<{ websiteId?: string; scriptUrl?: string }>({
  render: () => "",
  hydrate(_el, { websiteId, scriptUrl }) {
    initTracking({ websiteId, scriptUrl });
    trackPageview({ title: document.title });
  },
});
