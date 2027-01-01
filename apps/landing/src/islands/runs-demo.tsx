import { LockIcon as LockBoldIcon } from "@solar-icons/react/bold/lock";
import { type PointerEvent, useState } from "react";

import type { MascotMood } from "../components/chainos-mascot-moods.ts";
import { ChainosMascot } from "../components/chainos-mascot.tsx";
import { DemoWindow } from "../components/demo-window.tsx";
import { RevealFrame } from "../components/reveal-frame.tsx";
import { Segmented } from "../components/segmented.tsx";
import { runs } from "../content.ts";

const { demo } = runs;

const views = [
  { id: "runs", label: "Runs" },
  { id: "secrets", label: "Secrets" },
];

const badges: Record<string, string> = {
  Succeeded: "bg-ok-soft text-ok shadow-[inset_0_0_0_0.5px_var(--color-ok-line)]",
  Failed: "bg-bad-soft text-bad shadow-[inset_0_0_0_0.5px_var(--color-bad-line)]",
};

const reactions: Record<string, MascotMood> = { Succeeded: "approved", Failed: "error" };

const panel =
  "col-start-1 row-start-1 transition-[opacity,filter] duration-200 ease-out aria-hidden:pointer-events-none aria-hidden:opacity-0 aria-hidden:blur-[2px]";
const row = "grid items-center gap-x-4 px-3.5 py-2.5 shadow-[0_-0.5px_0_var(--color-line)] sm:px-4";
const runColumns =
  "grid-cols-[88px_minmax(0,1fr)_64px] sm:grid-cols-[96px_minmax(0,1fr)_96px_128px_64px]";
const secretColumns = "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_160px_140px]";

export default function RunsDemo({ frameClassName }: { frameClassName: string }) {
  const [view, setView] = useState("runs");
  const [reaction, setReaction] = useState<MascotMood>("idle");

  function settle(event: PointerEvent) {
    if (event.pointerType === "mouse") setReaction("idle");
  }

  return (
    <RevealFrame className={frameClassName}>
      <div className="relative">
        <ChainosMascot
          mood={view === "secrets" ? "hiding" : reaction}
          size="clamp(104px, 20vw, 248px)"
          className="absolute right-5 bottom-full translate-y-[28%] sm:right-6 lg:right-12"
        />
        <div className="relative">
          <DemoWindow>
            <div className="flex h-12 items-center px-3.5 sm:px-4">
              <Segmented label="View" items={views} value={view} onChange={setView} />
            </div>
            <div className="grid">
              <div aria-hidden={view !== "runs"} onPointerLeave={settle} className={panel}>
                <div className={`${row} ${runColumns} text-muted py-2 text-[12px]/5`}>
                  <span>Status</span>
                  <span>Workflow</span>
                  <span className="max-sm:hidden">Trigger</span>
                  <span className="max-sm:hidden">Started</span>
                  <span className="text-right">Duration</span>
                </div>
                {demo.runs.map((run) => (
                  <div
                    key={run.workflow}
                    onPointerEnter={() => setReaction(reactions[run.status])}
                    className={`${row} ${runColumns} hover:bg-raised/50 transition-colors duration-150`}
                  >
                    <span>
                      <span
                        className={`rounded-[5px] px-1.5 py-0.5 text-[12px]/5 ${badges[run.status]}`}
                      >
                        {run.status}
                      </span>
                    </span>
                    <span className="truncate font-medium tracking-[-0.005em]">{run.workflow}</span>
                    <span className="text-soft max-sm:hidden">{run.trigger}</span>
                    <span className="text-muted max-sm:hidden">{run.started}</span>
                    <span className="text-right font-mono text-[11.5px] tabular-nums">
                      {run.duration}
                    </span>
                  </div>
                ))}
              </div>
              <div aria-hidden={view !== "secrets"} className={panel}>
                <div className={`${row} ${secretColumns} text-muted py-2 text-[12px]/5`}>
                  <span>Name</span>
                  <span>Value</span>
                  <span className="max-sm:hidden">Saved</span>
                </div>
                {demo.secrets.map((secret) => (
                  <div key={secret.name} className={`${row} ${secretColumns}`}>
                    <span className="truncate font-mono text-[12px]">{secret.name}</span>
                    <span className="text-muted flex items-center gap-1.5">
                      <LockBoldIcon size={12} />
                      Never shown
                    </span>
                    <span className="text-muted max-sm:hidden">{secret.saved}</span>
                  </div>
                ))}
              </div>
            </div>
          </DemoWindow>
        </div>
      </div>
    </RevealFrame>
  );
}
