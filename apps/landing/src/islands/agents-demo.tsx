import { CheckIcon } from "@solar-icons/react/outline/check";
import { useState } from "react";

import { DemoWindow } from "../components/demo-window.tsx";
import { RevealFrame } from "../components/reveal-frame.tsx";
import { Segmented } from "../components/segmented.tsx";
import { agents } from "../content.ts";
import { useInView } from "../hooks/use-in-view.ts";
import CopyButton from "./copy-button.tsx";

const { demo } = agents;

export default function AgentsDemo({ frameClassName }: { frameClassName: string }) {
  const [clientId, setClientId] = useState(demo.clients[0].id);
  const client = demo.clients.find((item) => item.id === clientId) ?? demo.clients[0];
  const rootRef = useInView<HTMLDivElement>(0.5);

  return (
    <RevealFrame className={frameClassName}>
      <div ref={rootRef}>
        <DemoWindow>
          <div className="p-3.5 shadow-[0_0.5px_0_var(--color-line)] sm:p-4">
            <Segmented
              label="AI app"
              items={demo.clients}
              value={clientId}
              onChange={setClientId}
            />
            <div className="bg-well shadow-control mt-3 flex min-h-9 items-center gap-2 rounded-md py-1 pr-1 pl-3">
              <code className="text-ink min-w-0 flex-1 font-mono text-[12px]/5 break-words">
                {client.snippet}
              </code>
              <CopyButton text={client.snippet} label={`Copy ${client.label} setup`} />
            </div>
            <p className="text-muted mt-2.5 text-[12.5px]/[18px]">{client.hint}</p>
          </div>
          <div className="p-3.5 font-mono text-[12px]/5 sm:p-4">
            <p className="reveal-child flex gap-2.5">
              <span className="text-faint select-none">&gt;</span>
              <span className="font-sans text-[13px]/5">{demo.prompt}</span>
            </p>
            <ol className="mt-3 flex flex-col gap-1.5">
              {demo.calls.map((call, index) => (
                <li
                  key={call.tool}
                  className="reveal-child flex items-center gap-2.5"
                  style={{ transitionDelay: `${350 + index * 240}ms` }}
                >
                  <CheckIcon size={12} className="text-ok shrink-0" />
                  <span className="text-code shrink-0">{call.tool}</span>
                  <span className="text-muted min-w-0 truncate">{call.result}</span>
                </li>
              ))}
            </ol>
          </div>
        </DemoWindow>
      </div>
    </RevealFrame>
  );
}
