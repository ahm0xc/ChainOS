import { HomeIcon as HomeBoldIcon } from "@solar-icons/react/bold/home";
import { KeyIcon as KeyBoldIcon } from "@solar-icons/react/bold/key";
import { PauseIcon as PauseBoldIcon } from "@solar-icons/react/bold/pause";
import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { PlugIcon as PlugBoldIcon } from "@solar-icons/react/bold/plug";
import { StructureIcon as StructureBoldIcon } from "@solar-icons/react/bold/structure";
import { WidgetIcon as WidgetBoldIcon } from "@solar-icons/react/bold/widget";
import { ClockCircleIcon } from "@solar-icons/react/outline/clock-circle";
import { HomeIcon } from "@solar-icons/react/outline/home";
import { KeyIcon } from "@solar-icons/react/outline/key";
import { PlayIcon } from "@solar-icons/react/outline/play";
import { PlugIcon } from "@solar-icons/react/outline/plug";
import { StructureIcon } from "@solar-icons/react/outline/structure";
import { WidgetIcon } from "@solar-icons/react/outline/widget";
import { useRef, useState } from "react";

import type { MascotMood } from "../components/chainos-mascot-moods.ts";
import { ChainosMascot } from "../components/chainos-mascot.tsx";
import { StepStatus } from "../components/step-status.tsx";
import { hero } from "../content.ts";
import { useInView } from "../hooks/use-in-view.ts";
import { ChainosMark } from "../sections/chainos-mark.tsx";

const { demo } = hero;
const chain = demo.steps.slice(0, 3);
const branches = demo.steps.slice(3);
const straight = ["M0 58 H36"];
const fork = ["M0 58 C18 58 18 24 36 24", "M0 58 C18 58 18 92 36 92"];
const pageIcons = [
  { outline: HomeIcon, bold: HomeBoldIcon },
  { outline: WidgetIcon, bold: WidgetBoldIcon },
  { outline: StructureIcon, bold: StructureBoldIcon },
  { outline: PlayIcon, bold: PlayBoldIcon },
  { outline: KeyIcon, bold: KeyBoldIcon },
  { outline: PlugIcon, bold: PlugBoldIcon },
];
const greeting = 1600;
const celebration = 2000;
const rest = 1600;

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function Edge({ step, paths }: { step: string; paths: string[] }) {
  return (
    <span data-step={step} data-state="done" className="flex shrink-0 justify-center">
      <svg
        width="36"
        height="116"
        viewBox="0 0 36 116"
        fill="none"
        aria-hidden="true"
        className="hidden md:block"
      >
        {paths.map((path) => (
          <g key={path}>
            <path d={path} className="stroke-line" strokeWidth="1.5" />
            <path d={path} pathLength="1" className="edge-fill stroke-faint" strokeWidth="1.5" />
          </g>
        ))}
      </svg>
      <span className="bg-line relative h-3 w-px md:hidden">
        <span className="edge-bar bg-faint absolute inset-0" />
      </span>
    </span>
  );
}

function Node({ index }: { index: number }) {
  const step = demo.steps[index];

  return (
    <div
      data-step={index}
      data-state="done"
      className="bg-raised shadow-control flex h-12 min-w-0 items-center gap-2.5 rounded-[10px] p-2 pr-2.5 md:flex-1"
    >
      <span className="bg-line grid size-8 shrink-0 place-items-center rounded-[7px]">
        {step.icon ? (
          <img src={step.icon} width={16} height={16} alt="" className="size-4" />
        ) : (
          <ClockCircleIcon size={15} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium tracking-[-0.005em]">{step.title}</span>
        <span className="text-muted block truncate font-mono text-[11px]/4">{step.id}</span>
      </span>
      <StepStatus />
    </div>
  );
}

export default function HeroDemo() {
  const [mood, setMood] = useState<MascotMood>("wave");
  const runRef = useRef(0);
  const rootRef = useInView<HTMLDivElement>(0.2, () => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) play(greeting);
  });

  function mark(key: string, state: string) {
    rootRef.current
      ?.querySelectorAll(`[data-step="${key}"]`)
      .forEach((element) => element.setAttribute("data-state", state));
  }

  function offScreen() {
    const box = rootRef.current?.getBoundingClientRect();
    return document.hidden || !box || box.bottom < 0;
  }

  async function runOnce(id: number) {
    mark("run", "running");
    demo.steps.forEach((_, index) => mark(String(index), "pending"));
    chain.forEach((_, index) => mark(`edge-${index}`, "pending"));
    for (const [index, step] of chain.entries()) {
      await wait(220);
      if (runRef.current !== id) return;
      mark(String(index), "running");
      setMood(step.mood);
      await wait(step.work);
      if (runRef.current !== id) return;
      mark(String(index), "done");
      mark(`edge-${index}`, "done");
    }
    await wait(220);
    if (runRef.current !== id) return;
    await Promise.all(
      branches.map(async (step, offset) => {
        mark(String(chain.length + offset), "running");
        setMood(step.mood);
        await wait(step.work);
        if (runRef.current === id) mark(String(chain.length + offset), "done");
      }),
    );
    if (runRef.current !== id) return;
    mark("run", "done");
    setMood("success");
  }

  async function play(delay = 0) {
    const id = ++runRef.current;
    mark("loop", "running");
    await wait(delay);
    while (runRef.current === id) {
      if (offScreen()) {
        await wait(800);
        continue;
      }
      await runOnce(id);
      await wait(celebration);
      if (runRef.current !== id) return;
      setMood("idle");
      await wait(rest);
    }
  }

  function pause() {
    runRef.current += 1;
    mark("loop", "pending");
    setMood("asleep");
    mark("run", "done");
    demo.steps.forEach((_, index) => mark(String(index), "done"));
    chain.forEach((_, index) => mark(`edge-${index}`, "done"));
  }

  function toggle() {
    if (
      rootRef.current?.querySelector('[data-step="loop"]')?.getAttribute("data-state") === "running"
    ) {
      pause();
    } else {
      play();
    }
  }

  function wake() {
    if (mood === "asleep") play();
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={rootRef}
        className="bg-canvas shadow-window flex min-h-0 flex-1 overflow-hidden rounded-t-[12px] [mask-image:linear-gradient(black_80%,transparent)] text-left text-[13px]/5"
      >
        <div
          aria-hidden="true"
          className="hidden w-[188px] shrink-0 flex-col gap-0.5 p-2 shadow-[0.5px_0_0_var(--color-line)] lg:flex"
        >
          <span className="flex h-9 items-center gap-2 px-2 font-medium">
            <span className="[&>svg]:size-4">
              <ChainosMark />
            </span>
            ChainOS
          </span>
          {demo.pages.map((page, index) => {
            const { outline, bold } = pageIcons[index];
            const Icon = page === demo.currentPage ? bold : outline;
            return (
              <span
                key={page}
                className={`flex h-8 items-center gap-2.5 rounded-[7px] px-2 ${page === demo.currentPage ? "bg-raised text-ink" : "text-muted"}`}
              >
                <Icon size={15} />
                {page}
              </span>
            );
          })}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            data-step="run"
            data-state="done"
            className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-3.5 shadow-[0_0.5px_0_var(--color-line)]"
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
              onClick={toggle}
              data-step="loop"
              data-state="pending"
              aria-label="Play or pause the workflow run"
              className="bg-raised shadow-control hover:bg-line grid size-7 shrink-0 place-items-center rounded-md transition-[background-color,transform] duration-150 ease-out active:scale-[0.94]"
            >
              <span className="swap">
                <PlayBoldIcon data-when="pending" size={11} />
                <PauseBoldIcon data-when="running" size={11} />
              </span>
            </button>
          </div>
          <div className="dot-grid flex shrink-0 flex-col px-3 py-4 md:flex-row md:items-center md:px-6 md:py-7">
            {chain.map((step, index) => (
              <div key={step.id} className="contents">
                <Node index={index} />
                <Edge step={`edge-${index}`} paths={index === chain.length - 1 ? fork : straight} />
              </div>
            ))}
            <div className="flex min-w-0 flex-col gap-3 md:flex-1 md:gap-5">
              {branches.map((step, offset) => (
                <Node key={step.id} index={chain.length + offset} />
              ))}
            </div>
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
        </div>
      </div>
      <ChainosMascot
        mood={mood}
        size="clamp(112px, 26vw, 380px)"
        onPointerDown={wake}
        className="absolute right-8 bottom-full translate-y-[22%] sm:right-32 sm:translate-y-[23%] lg:right-36"
      />
    </div>
  );
}
