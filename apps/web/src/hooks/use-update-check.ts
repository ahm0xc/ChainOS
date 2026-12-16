import { useQuery } from "@tanstack/react-query";

import type { UpdateStatus } from "~/lib/updates/latest-release";

const STORAGE_KEY = "update-check";
const checkEvery = 12 * 60 * 60 * 1000;

type StoredCheck = { version: string; checkedAt: number; update: UpdateStatus | null };

function readStoredCheck(): StoredCheck | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as StoredCheck | null;
    return stored?.version === __CHAINOS_VERSION__ ? stored : null;
  } catch {
    return null;
  }
}

async function checkForUpdate() {
  const stored = readStoredCheck();
  if (stored && Date.now() - stored.checkedAt < checkEvery) return stored.update;

  const response = await fetch("/api/updates/check");
  if (!response.ok) throw new Error(`The update check failed with ${response.status}.`);
  const { update } = (await response.json()) as { update: UpdateStatus | null };
  const check: StoredCheck = { version: __CHAINOS_VERSION__, checkedAt: Date.now(), update };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(check));
  return update;
}

export function useUpdateCheck() {
  return useQuery({
    queryKey: ["update-check"],
    queryFn: checkForUpdate,
    staleTime: checkEvery,
    retry: false,
    retryOnMount: false,
    refetchOnWindowFocus: false,
  });
}
