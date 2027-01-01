import { useBlocker } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { ActionBar, ActionBarActions, ActionBarLabel } from "~/components/ui/action-bar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

export type UnsavedAction = "save" | "publish";

export function UnsavedChangesBar({
  pending,
  busy,
  onDiscard,
  onSave,
  onPublish,
}: {
  pending: UnsavedAction | null;
  busy: boolean;
  onDiscard: () => void;
  onSave: () => void;
  onPublish: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-4 z-10 flex justify-center">
      <ActionBar aria-label="Unsaved changes" className="pointer-events-auto">
        <ActionBarLabel>Unsaved changes</ActionBarLabel>
        <ActionBarActions>
          <Button variant="ghost" disabled={busy} onClick={onDiscard}>
            Discard
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onSave}>
            {pending === "save" ? <Spinner /> : null}
            Save draft
          </Button>
          <Button disabled={busy} onClick={onPublish}>
            {pending === "publish" ? <Spinner className="text-current" /> : null}
            Publish
          </Button>
        </ActionBarActions>
      </ActionBar>
    </div>
  );
}

export function UnsavedLeaveDialog({
  hasUnsavedChanges,
  onSave,
}: {
  hasUnsavedChanges: boolean;
  onSave: () => Promise<boolean>;
}) {
  const [saving, setSaving] = useState(false);
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => hasUnsavedChanges && current.pathname !== next.pathname,
    enableBeforeUnload: false,
    withResolver: true,
  });

  async function saveAndLeave() {
    setSaving(true);
    const saved = await onSave();
    setSaving(false);
    if (saved) blocker.proceed?.();
    else blocker.reset?.();
  }

  return (
    <AlertDialog
      open={blocker.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            This workflow has changes that are not saved. Save them as a draft, or leave and lose
            them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Stay</AlertDialogCancel>
          <AlertDialogAction
            variant="secondary"
            disabled={saving}
            onClick={() => blocker.proceed?.()}
          >
            Discard and leave
          </AlertDialogAction>
          <AlertDialogAction disabled={saving} onClick={() => void saveAndLeave()}>
            {saving ? <Spinner className="text-current" /> : null}
            Save draft and leave
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function useSaveShortcut(onSave: () => void) {
  const onSaveRef = useRef(onSave);

  useEffect(() => {
    onSaveRef.current = onSave;
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      onSaveRef.current();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
