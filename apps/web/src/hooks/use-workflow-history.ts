import { useEffect, useRef } from "react";

import { isTyping } from "~/lib/is-typing";

const settleMs = 400;
const maxSteps = 100;

function isInDialog(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    target.closest("[role='dialog'], [role='alertdialog']") !== null
  );
}

export function useWorkflowHistory({
  graphJson,
  dragging,
  disabled,
  onRestore,
}: {
  graphJson: string;
  dragging: boolean;
  disabled: boolean;
  onRestore: (graphJson: string) => void;
}) {
  const store = useRef({
    past: [] as string[],
    future: [] as string[],
    committed: graphJson,
    latest: graphJson,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  const live = useRef({ dragging, disabled, onRestore });

  function commit() {
    const current = store.current;
    clearTimeout(current.timer);
    if (current.latest === current.committed) return;
    current.past.push(current.committed);
    if (current.past.length > maxSteps) current.past.shift();
    current.committed = current.latest;
    current.future = [];
  }

  function step(direction: "undo" | "redo") {
    const current = store.current;
    if (live.current.disabled || live.current.dragging) return;
    commit();
    const from = direction === "undo" ? current.past : current.future;
    const to = direction === "undo" ? current.future : current.past;
    const next = from.pop();
    if (next === undefined) return;
    to.push(current.committed);
    current.committed = next;
    current.latest = next;
    live.current.onRestore(next);
  }

  const actions = useRef({ commit, step });

  useEffect(() => {
    live.current = { dragging, disabled, onRestore };
    actions.current = { commit, step };
  });

  useEffect(() => {
    const current = store.current;
    current.latest = graphJson;
    clearTimeout(current.timer);
    if (dragging || graphJson === current.committed) return;
    current.timer = setTimeout(() => actions.current.commit(), settleMs);
  }, [graphJson, dragging]);

  useEffect(() => {
    const current = store.current;
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      if (isTyping(event.target) || isInDialog(event.target)) return;
      event.preventDefault();
      actions.current.step(key === "y" || event.shiftKey ? "redo" : "undo");
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      clearTimeout(current.timer);
    };
  }, []);
}
