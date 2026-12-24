import { useMemo, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function idsIn(stored: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(stored ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function useKeptExamples(workflowId: string) {
  const storageKey = `kept-examples:${workflowId}`;
  const stored = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(storageKey),
    () => null,
  );
  const kept = useMemo(() => idsIn(stored), [stored]);

  function keep(id: string) {
    localStorage.setItem(storageKey, JSON.stringify([...new Set([...kept, id])]));
    listeners.forEach((listener) => listener());
  }

  return { kept, keep };
}
