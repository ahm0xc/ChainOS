import { defineIsland } from "@hamur/adapter-html";

import { inView } from "../../lib/in-view.ts";

export default defineIsland<{ threshold: number }>({
  render: () => "",
  hydrate(el, { threshold }) {
    return el.parentElement ? inView(el.parentElement, threshold) : undefined;
  },
});
