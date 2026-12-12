import { useSyncExternalStore } from "react";

function subscribe() {
  return () => {};
}

export function useOrigin() {
  return useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => "",
  );
}
