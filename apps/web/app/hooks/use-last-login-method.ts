import { useSyncExternalStore } from "react";

import { authClient } from "#app/lib/auth/client";

function subscribe() {
  return () => {};
}

function getSnapshot() {
  return authClient.getLastUsedLoginMethod();
}

function getServerSnapshot() {
  return null;
}

export function useLastLoginMethod() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
