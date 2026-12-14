import type { HtmlIsland } from "@hamur/adapter-html";

import { bindCopy } from "../../lib/copy.ts";
import { inView } from "../../lib/in-view.ts";
import { bindSegmented } from "../../lib/segmented.ts";

type Client = { id: string; label: string; snippet: string; hint: string };

export default {
  render: () => "",
  hydrate(el, { clients }) {
    const root = el.parentElement;
    const group = root?.querySelector<HTMLElement>('[role="group"]');
    const snippet = root?.querySelector("[data-snippet]");
    const hint = root?.querySelector("[data-hint]");
    const button = root?.querySelector<HTMLButtonElement>("[data-copy]");
    if (!root || !group || !snippet || !hint || !button) return;

    const stopSegmented = bindSegmented(group, (id) => {
      const client = clients.find((item) => item.id === id) ?? clients[0];
      snippet.textContent = client.snippet;
      hint.textContent = client.hint;
      button.dataset.copy = client.snippet;
      button.setAttribute("aria-label", `Copy ${client.label} setup`);
    });
    const stopCopy = bindCopy(button);
    const stopInView = inView(root, 0.5);
    return () => {
      stopSegmented();
      stopCopy();
      stopInView();
    };
  },
} satisfies HtmlIsland<{ clients: Client[] }>;
