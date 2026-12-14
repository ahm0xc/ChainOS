import type { HtmlIsland } from "@hamur/adapter-html";

import { bindSegmented } from "../../lib/segmented.ts";

export default {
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
} satisfies HtmlIsland<Record<string, never>>;
