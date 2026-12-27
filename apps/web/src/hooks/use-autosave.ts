import type { WorkflowGraph } from "@repo/engine/graph";
import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { toast } from "~/components/ui/toast";
import { discardPreloads } from "~/lib/router/preload";
import { saveDraft } from "~/lib/workflows/functions";

export type SaveStatus = "saved" | "saving" | "unsaved" | "conflict";

export type SavedDraft = Awaited<ReturnType<typeof saveDraft>>;

const debounceMs = 800;

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function useAutosave({
  workflowId,
  revision,
  savedJson,
  onSaved,
}: {
  workflowId: string;
  revision: number;
  savedJson: string;
  onSaved: (saved: SavedDraft) => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<SaveStatus>("saved");
  const onSavedRef = useRef(onSaved);
  const store = useRef({
    revision,
    savedJson,
    pendingJson: null as string | null,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    inFlight: null as Promise<void> | null,
    stopped: false,
  });

  async function send(json: string) {
    const current = store.current;
    try {
      const saved = await saveDraft({
        data: {
          workflowId,
          revision: current.revision,
          graph: JSON.parse(json) as WorkflowGraph,
        },
      });
      discardPreloads(router);
      current.revision = saved.revision;
      current.savedJson = json;
      onSavedRef.current(saved);
      setStatus(current.pendingJson === null ? "saved" : "unsaved");
    } catch (error) {
      const message = messageOf(error);
      if (message.includes("changed somewhere else")) {
        current.stopped = true;
        current.pendingJson = null;
        setStatus("conflict");
        toast.add({
          type: "error",
          title: "Autosave stopped",
          description: message,
        });
        return;
      }
      if (current.pendingJson === null) current.pendingJson = json;
      setStatus("unsaved");
      toast.add({
        type: "error",
        title: "Couldn’t save the workflow",
        description: message,
      });
    }
  }

  async function flush() {
    const current = store.current;
    clearTimeout(current.timer);
    if (current.inFlight) await current.inFlight;
    if (current.stopped) return false;
    const json = current.pendingJson;
    if (json === null) return true;
    current.pendingJson = null;
    setStatus("saving");
    current.inFlight = send(json).finally(() => {
      current.inFlight = null;
    });
    await current.inFlight;
    return current.pendingJson === null && !current.stopped;
  }

  const flushRef = useRef(flush);

  const notify = useCallback((json: string) => {
    const current = store.current;
    if (current.stopped) return;
    clearTimeout(current.timer);
    if (json === current.savedJson && !current.inFlight) {
      current.pendingJson = null;
      setStatus("saved");
      return;
    }
    current.pendingJson = json;
    setStatus("unsaved");
    current.timer = setTimeout(() => void flushRef.current(), debounceMs);
  }, []);

  useEffect(() => {
    onSavedRef.current = onSaved;
    flushRef.current = flush;
  });

  useEffect(() => {
    const current = store.current;
    function warn(event: BeforeUnloadEvent) {
      if (current.pendingJson !== null || current.inFlight) event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      void flushRef.current();
    };
  }, []);

  return { status, notify, flush };
}
