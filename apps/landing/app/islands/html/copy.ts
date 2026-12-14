import type { HtmlIsland } from "@hamur/adapter-html";

import { bindCopy } from "../../lib/copy.ts";

export default {
  render: () => "",
  hydrate(el) {
    const removers = [
      ...(el.parentElement?.querySelectorAll<HTMLButtonElement>("[data-copy]") ?? []),
    ].map(bindCopy);
    return () => removers.forEach((remove) => remove());
  },
} satisfies HtmlIsland<Record<string, never>>;
