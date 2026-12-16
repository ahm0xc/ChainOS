import { MinusIcon } from "@solar-icons/react/outline/minus";
import { useSyncExternalStore } from "react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { ChainosLogo } from "~/components/ui/chainos-logo";
import { useUpdateCheck } from "~/hooks/use-update-check";

const STORAGE_KEY = "dismissed-update";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function dismiss(version: string) {
  localStorage.setItem(STORAGE_KEY, version);
  listeners.forEach((listener) => listener());
}

function useDismissedVersion() {
  return useSyncExternalStore<string | null | undefined>(
    subscribe,
    () => localStorage.getItem(STORAGE_KEY),
    () => undefined,
  );
}

export function UpdateNotice() {
  const { data: update } = useUpdateCheck();
  const dismissed = useDismissedVersion();

  if (!update || dismissed === undefined || dismissed === update.latest) return null;

  return (
    <Alert
      role="status"
      variant="promo"
      className="aspect-[5/4] bg-[url(/images/new-version-banner.webp)] bg-cover group-data-[collapsible=icon]:hidden"
    >
      <div className="flex h-full flex-col items-start justify-between">
        <div className="flex w-full flex-col gap-0.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <ChainosLogo className="size-6" aria-hidden="true" />
            <Button
              variant="promo-ghost"
              size="icon-xs"
              aria-label="Dismiss"
              onClick={() => dismiss(update.latest)}
            >
              <MinusIcon />
            </Button>
          </div>
          <AlertTitle>Update available</AlertTitle>
          <AlertDescription>
            ChainOS {update.latest} is out. You&apos;re on {update.current}.
          </AlertDescription>
        </div>
        <Button
          variant="promo"
          size="xs"
          render={<a href={update.upgradeUrl} target="_blank" rel="noreferrer" />}
          nativeButton={false}
        >
          Upgrade guide
        </Button>
      </div>
    </Alert>
  );
}
