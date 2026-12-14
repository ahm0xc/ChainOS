import type { HtmlIsland } from "@hamur/adapter-html";

import { inView } from "../../lib/in-view.ts";

export default {
  render: () => "",
  hydrate(el, { threshold }) {
    return el.parentElement ? inView(el.parentElement, threshold) : undefined;
  },
} satisfies HtmlIsland<{ threshold: number }>;
