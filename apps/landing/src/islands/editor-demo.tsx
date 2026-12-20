import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { CodeIcon } from "@solar-icons/react/outline/code";
import { useRef } from "react";

import { DemoWindow } from "../components/demo-window.tsx";
import { RevealFrame } from "../components/reveal-frame.tsx";
import { StepStatus } from "../components/step-status.tsx";
import { editor } from "../content.ts";
import { useInView } from "../hooks/use-in-view.ts";

const { demo } = editor;
const edges = ["M0 24 C20 24 20 40 40 40", "M0 40 C20 40 20 24 40 24"];

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function Edge({ index }: { index: number }) {
  return (
    <span data-step={index} data-state="done" className="flex shrink-0 justify-center">
      <svg
        width="40"
        height="64"
        viewBox="0 0 40 64"
        fill="none"
        aria-hidden="true"
        className="hidden sm:block"
      >
        <path d={edges[index]} className="stroke-line" strokeWidth="1.5" />
        <path
          d={edges[index]}
          pathLength="1"
          className="edge-fill stroke-faint"
          strokeWidth="1.5"
        />
      </svg>
      <span className="bg-line relative h-5 w-px sm:hidden">
        <span className="edge-bar bg-faint absolute inset-0" />
      </span>
    </span>
  );
}

export default function EditorDemo({ frameClassName }: { frameClassName: string }) {
  const runRef = useRef(0);
  const rootRef = useInView<HTMLDivElement>(0.6, () => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) run();
  });

  function mark(key: string, state: string) {
    rootRef.current
      ?.querySelectorAll(`[data-step="${key}"]`)
      .forEach((element) => element.setAttribute("data-state", state));
  }

  async function run() {
    const id = ++runRef.current;
    mark("run", "running");
    demo.steps.forEach((_, index) => mark(String(index), "pending"));
    for (const [index, step] of demo.steps.entries()) {
      await wait(index === 0 ? 200 : 240);
      if (runRef.current !== id) return;
      mark(String(index), "running");
      await wait(step.work);
      if (runRef.current !== id) return;
      mark(String(index), "done");
    }
    mark("run", "done");
  }

  return (
    <RevealFrame className={frameClassName}>
      <div ref={rootRef}>
        <DemoWindow>
          <div
            data-step="run"
            data-state="done"
            className="flex h-11 items-center gap-2 pr-2 pl-3.5 shadow-[0_0.5px_0_var(--color-line)]"
          >
            <p className="min-w-0 truncate">
              <span className="text-muted max-sm:hidden">{demo.project} / </span>
              {demo.workflow}
            </p>
            <span className="swap ml-auto shrink-0 justify-items-end text-[12px]/5">
              <span data-when="running" className="text-muted">
                Running
              </span>
              <span data-when="done" className="flex items-center gap-2">
                <span className="text-muted font-mono text-[11.5px] max-sm:hidden">
                  {demo.duration}
                </span>
                <span className="bg-ok-soft text-ok rounded-[5px] px-1.5 shadow-[inset_0_0_0_0.5px_var(--color-ok-line)]">
                  Succeeded
                </span>
              </span>
            </span>
            <button
              type="button"
              onClick={run}
              className="bg-raised shadow-control hover:bg-line flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[12px]/5 font-medium transition-[background-color,transform] duration-150 ease-out active:scale-[0.97]"
            >
              <PlayBoldIcon size={11} />
              Run
            </button>
          </div>
          <div className="dot-grid flex flex-col px-4 py-7 sm:flex-row sm:items-start sm:px-5 sm:pt-12 sm:pb-[68px]">
            {demo.steps.map((step, index) => (
              <div key={step.id} className="contents">
                <div
                  data-step={index}
                  data-state="done"
                  className={`bg-raised shadow-control flex min-w-0 items-center gap-2.5 rounded-[10px] p-2 pr-2.5 sm:flex-1 ${index === 1 ? "sm:translate-y-4" : ""}`}
                >
                  <span className="bg-line grid size-8 shrink-0 place-items-center rounded-[7px]">
                    {step.icon ? (
                      <img
                        src={step.icon}
                        width={16}
                        height={16}
                        alt=""
                        loading="lazy"
                        className="size-4"
                      />
                    ) : (
                      <CodeIcon size={15} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium tracking-[-0.005em]">
                      {step.title}
                    </span>
                    <span className="text-muted block truncate font-mono text-[11px]/4">
                      {step.id}
                    </span>
                  </span>
                  <StepStatus />
                </div>
                {index < edges.length ? <Edge index={index} /> : null}
              </div>
            ))}
          </div>
          <ol className="px-3.5 py-2.5 font-mono text-[11.5px]/5 shadow-[0_-0.5px_0_var(--color-line)]">
            {demo.steps.map((step, index) => (
              <li
                key={step.id}
                data-step={index}
                data-state="done"
                className="flex items-center gap-3 py-0.5"
              >
                <StepStatus />
                <span className="text-soft shrink-0">{step.id}</span>
                <span className="swap min-w-0 flex-1 justify-items-end">
                  <span data-when="running" className="text-muted">
                    running
                  </span>
                  <span data-when="done" className="flex min-w-0 gap-4">
                    <span className="text-muted truncate">{step.output}</span>
                    <span className="w-12 shrink-0 text-right">{step.took}</span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </DemoWindow>
      </div>
    </RevealFrame>
  );
}
