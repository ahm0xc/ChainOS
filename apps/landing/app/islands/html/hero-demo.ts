import type { HtmlIsland } from "@hamur/adapter-html";

import { inView, prefersReducedMotion } from "../../lib/in-view.ts";
import { marker, wait } from "../../lib/steps.ts";

type Step = { work: number };

const hold = 2600;

export default {
  render: () => "",
  hydrate(el, { steps, chain }) {
    const root = el.parentElement;
    if (!root) return;
    const mark = marker(root);
    const chainSteps = steps.slice(0, chain);
    const branches = steps.slice(chain);
    let current = 0;

    function offScreen() {
      const box = root?.getBoundingClientRect();
      return document.hidden || !box || box.bottom < 0;
    }

    async function runOnce(id: number) {
      mark("run", "running");
      steps.forEach((_, index) => mark(String(index), "pending"));
      chainSteps.forEach((_, index) => mark(`edge-${index}`, "pending"));
      for (const [index, step] of chainSteps.entries()) {
        await wait(220);
        if (current !== id) return;
        mark(String(index), "running");
        await wait(step.work);
        if (current !== id) return;
        mark(String(index), "done");
        mark(`edge-${index}`, "done");
      }
      await wait(220);
      if (current !== id) return;
      await Promise.all(
        branches.map(async (step, offset) => {
          mark(String(chain + offset), "running");
          await wait(step.work);
          if (current === id) mark(String(chain + offset), "done");
        }),
      );
      if (current === id) mark("run", "done");
    }

    async function play() {
      const id = ++current;
      mark("loop", "running");
      while (current === id) {
        if (offScreen()) {
          await wait(800);
          continue;
        }
        await runOnce(id);
        await wait(hold);
      }
    }

    function pause() {
      current += 1;
      mark("loop", "pending");
      mark("run", "done");
      steps.forEach((_, index) => mark(String(index), "done"));
      chainSteps.forEach((_, index) => mark(`edge-${index}`, "done"));
    }

    function toggle() {
      if (root?.querySelector('[data-step="loop"]')?.getAttribute("data-state") === "running")
        pause();
      else play();
    }

    const button = root.querySelector('button[data-step="loop"]');
    button?.addEventListener("click", toggle);
    const stop = inView(root, 0.2, () => {
      if (!prefersReducedMotion()) play();
    });
    return () => {
      current += 1;
      stop();
      button?.removeEventListener("click", toggle);
    };
  },
} satisfies HtmlIsland<{ steps: Step[]; chain: number }>;
