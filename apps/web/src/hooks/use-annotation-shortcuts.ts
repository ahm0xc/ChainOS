import { useEffect, useRef } from "react";

import { isTyping } from "~/lib/is-typing";

const GO_TO_SEQUENCE_TIMEOUT_MS = 1000;

type AnnotationShortcutActions = {
  note: () => void;
  section: () => void;
  video: () => void;
};

const actionByKey: Record<string, keyof AnnotationShortcutActions> = {
  n: "note",
  s: "section",
  v: "video",
};

function isInOverlay(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    target.closest("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']") !==
      null
  );
}

export function useAnnotationShortcuts(actions: AnnotationShortcutActions) {
  const live = useRef(actions);
  const goToArmedAtRef = useRef<number | null>(null);

  useEffect(() => {
    live.current = actions;
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) return;
      const goToArmedAt = goToArmedAtRef.current;
      goToArmedAtRef.current = null;
      if (isTyping(event.target) || isInOverlay(event.target)) return;

      const key = event.key.toLowerCase();
      if (key === "g") {
        goToArmedAtRef.current = event.timeStamp;
        return;
      }
      // "g" then a letter is an app-wide go-to sequence (g s opens settings), so it must not also add a block
      if (goToArmedAt !== null && event.timeStamp - goToArmedAt <= GO_TO_SEQUENCE_TIMEOUT_MS) {
        return;
      }

      const action = actionByKey[key];
      if (!action) return;
      event.preventDefault();
      live.current[action]();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
