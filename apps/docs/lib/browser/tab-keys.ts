import { getHotkeyManager } from "@tanstack/hotkeys";
import type { RegisterableHotkey } from "@tanstack/hotkeys";

type Pick = (tabs: HTMLElement[], at: number) => HTMLElement | undefined;

const moves: [RegisterableHotkey, Pick][] = [
  ["ArrowLeft", (tabs, at) => tabs[at - 1] ?? tabs.at(-1)],
  ["ArrowRight", (tabs, at) => tabs[at + 1] ?? tabs[0]],
  ["Home", (tabs) => tabs[0]],
  ["End", (tabs) => tabs.at(-1)],
];

function moveTab(event: KeyboardEvent, pick: Pick) {
  const current =
    event.target instanceof Element ? event.target.closest<HTMLElement>("[role=tab]") : null;
  const tabs = [
    ...(current?.closest("[role=tablist]")?.querySelectorAll<HTMLElement>("[role=tab]") ?? []),
  ];
  pick(tabs, current ? tabs.indexOf(current) : -1)?.click();
}

export function bindTabKeys() {
  const manager = getHotkeyManager();
  for (const tablist of document.querySelectorAll<HTMLElement>("[role=tablist]"))
    for (const [key, pick] of moves)
      manager.register(key, (event) => moveTab(event, pick), {
        target: tablist,
        ignoreInputs: false,
      });
}
