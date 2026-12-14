import type { HtmlIsland } from "@hamur/adapter-html";

import { inView, prefersReducedMotion } from "../../lib/in-view.ts";
import { marker, wait } from "../../lib/steps.ts";

type Step = { work: number };

export default {
  render: () => "",
  hydrate(el, { steps }) {
    const root = el.parentElement;
    if (!root) return;
    const mark = marker(root);
    let current = 0;

    async function run() {
      const id = ++current;
      mark("run", "running");
      steps.forEach((_, index) => mark(String(index), "pending"));
      for (const [index, step] of steps.entries()) {
        await wait(index === 0 ? 200 : 240);
        if (current !== id) return;
        mark(String(index), "running");
        await wait(step.work);
        if (current !== id) return;
        mark(String(index), "done");
      }
      mark("run", "done");
    }

    const button = root.querySelector("button[data-run]");
    button?.addEventListener("click", run);
    const stop = inView(root, 0.6, () => {
      if (!prefersReducedMotion()) run();
    });
    return () => {
      current += 1;
      stop();
      button?.removeEventListener("click", run);
    };
  },
} satisfies HtmlIsland<{ steps: Step[] }>;
