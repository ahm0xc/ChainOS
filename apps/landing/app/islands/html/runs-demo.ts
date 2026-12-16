import { defineIsland } from "@hamur/adapter-html";

import { bindSegmented } from "../../lib/segmented.ts";

export default defineIsland<Record<string, never>>({
  render: () => "",
  hydrate(el) {
    const root = el.parentElement;
    const group = root?.querySelector<HTMLElement>('[role="group"]');
    if (!root || !group) return;
    return bindSegmented(group, (id) => {
      root.querySelectorAll("[data-panel]").forEach((panel) => {
        panel.setAttribute("aria-hidden", String(panel.getAttribute("data-panel") !== id));
      });
    });
  },
});
