import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

const SEQUENCE_TIMEOUT_MS = 1000;

const destinations = {
  o: "/",
  p: "/projects",
  w: "/workflows",
  r: "/runs",
  c: "/connect",
  s: "/settings",
} as const;

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.closest("input, textarea, select, [contenteditable], [role='textbox']") !== null
  );
}

export function useGoToShortcuts() {
  const router = useRouter();
  const armedAtRef = useRef<number | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (isTyping(event.target)) {
        armedAtRef.current = null;
        return;
      }

      const key = event.key.toLowerCase();
      const armedAt = armedAtRef.current;
      armedAtRef.current = null;

      if (armedAt !== null && event.timeStamp - armedAt <= SEQUENCE_TIMEOUT_MS) {
        if (key in destinations) {
          event.preventDefault();
          void router.navigate({ to: destinations[key as keyof typeof destinations] });
          return;
        }
      }

      if (key === "g") armedAtRef.current = event.timeStamp;
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [router]);
}
