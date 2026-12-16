import { defineIsland } from "@hamur/adapter-html";

import { bindCopy } from "../../lib/copy.ts";

export default defineIsland<Record<string, never>>({
  render: () => "",
  hydrate(el) {
    const removers = [
      ...(el.parentElement?.querySelectorAll<HTMLButtonElement>("[data-copy]") ?? []),
    ].map(bindCopy);
    return () => removers.forEach((remove) => remove());
  },
});
