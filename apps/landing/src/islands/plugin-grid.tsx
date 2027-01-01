import { type PointerEvent, useState } from "react";

import type { MascotMood } from "../components/chainos-mascot-moods.ts";
import { ChainosMascot } from "../components/chainos-mascot.tsx";
import { type PluginItem, plugins } from "../content.ts";

const leftPlugins = plugins.items.slice(0, 4);
const rightPlugins = plugins.items.slice(4);

function PluginCells({
  items,
  onPick,
}: {
  items: PluginItem[];
  onPick: (mood: MascotMood) => void;
}) {
  return (
    <ul className="bg-line grid grid-cols-2 gap-px">
      {items.map((item) => (
        <li
          key={item.name}
          onPointerEnter={() => onPick(item.mood)}
          className="bg-page hover:bg-canvas flex min-h-[128px] flex-col justify-center p-5 transition-colors duration-150"
        >
          <span className="flex items-center gap-2.5 text-[15px]/6 font-medium tracking-[-0.01em]">
            <img src={item.icon} width={20} height={20} alt="" loading="lazy" className="size-5" />
            {item.name}
          </span>
          <span className="text-muted mt-2 text-[13px]/5">{item.body}</span>
        </li>
      ))}
    </ul>
  );
}

export default function PluginGrid() {
  const [mood, setMood] = useState<MascotMood>("connecting");

  function unplug(event: PointerEvent) {
    if (event.pointerType === "mouse") setMood("connecting");
  }

  return (
    <div
      onPointerLeave={unplug}
      className="bg-line mt-6 grid gap-px overflow-hidden rounded-[14px] shadow-[0_0_0_0.5px_var(--color-line)] lg:grid-cols-[1fr_1.1fr_1fr]"
    >
      <PluginCells items={leftPlugins} onPick={setMood} />
      <div
        onPointerEnter={unplug}
        className="bg-page flex flex-col items-center justify-center p-7 text-center max-lg:order-first sm:p-9"
      >
        <ChainosMascot mood={mood} size={208} className="-mt-10 -mb-5" />
        <h2 id="plugins-title" className="text-[19px]/7 font-medium tracking-[-0.015em]">
          {plugins.title}
        </h2>
        <p className="text-soft mt-3 max-w-[380px] text-[15px]/6 text-pretty">{plugins.lead}</p>
      </div>
      <PluginCells items={rightPlugins} onPick={setMood} />
    </div>
  );
}
