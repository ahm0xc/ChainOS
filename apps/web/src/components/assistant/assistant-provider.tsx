import { useRouter } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { messageOf } from "~/components/app/notify";
import type { MascotMood } from "~/components/ui/chainos-mascot-moods";
import {
  applyEvent,
  emptyChat,
  waitingCalls,
  withCallStatuses,
  withUserMessage,
} from "~/lib/assistant/chat-state";
import type { ChatState } from "~/lib/assistant/chat-state";
import { getAssistantConversation, getAssistantUsage } from "~/lib/assistant/functions";
import { assistantMood } from "~/lib/assistant/mood";
import type { AssistantStatus } from "~/lib/assistant/mood";
import type { AssistantEvent, ChatRequest, ContextItem } from "~/lib/assistant/types";

const celebrationMs = 2400;
const toggleShortcutKey = "j";

type Decision = "approve" | "deny";

type AssistantValue = {
  enabled: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  revision: number;
  setBeforeRequest: (prepare: (() => Promise<boolean>) | null) => void;
  chat: ChatState;
  status: AssistantStatus;
  mood: MascotMood;
  send: (text: string, context: ContextItem[]) => void;
  decide: (decisions: Record<string, Decision>) => void;
  stop: () => void;
  newChat: () => void;
  openConversation: (conversationId: string) => void;
};

const disabled: AssistantValue = {
  enabled: false,
  open: false,
  setOpen: () => {},
  toggle: () => {},
  revision: 0,
  setBeforeRequest: () => {},
  chat: emptyChat,
  status: "idle",
  mood: "idle",
  send: () => {},
  decide: () => {},
  stop: () => {},
  newChat: () => {},
  openConversation: () => {},
};

const AssistantContext = createContext<AssistantValue>(disabled);

export function useAssistant() {
  return useContext(AssistantContext);
}

async function* eventsOf(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line) as AssistantEvent;
    }
    if (done) return;
  }
}

async function refusalOf(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  const error = body && typeof body === "object" && "error" in body ? body.error : null;
  return typeof error === "string" ? error : "The assistant could not be reached. Try again.";
}

function ActiveAssistant({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [chat, setChat] = useState<ChatState>(emptyChat);
  const [status, setStatus] = useState<AssistantStatus>("idle");
  const [justFinished, setJustFinished] = useState(false);
  const request = useRef<AbortController | null>(null);
  const beforeRequest = useRef<(() => Promise<boolean>) | null>(null);
  const chatRef = useRef(chat);
  chatRef.current = chat;

  const refreshPage = useCallback(async () => {
    await router.invalidate();
    setRevision((current) => current + 1);
  }, [router]);

  const reload = useCallback(async (conversationId: string) => {
    const conversation = await getAssistantConversation({ data: { conversationId } });
    if (request.current !== null) return;
    setChat((current) =>
      current.conversationId === conversationId
        ? { ...current, title: conversation.title, messages: conversation.messages }
        : current,
    );
  }, []);

  const stream = useCallback(
    async (body: ChatRequest) => {
      request.current?.abort();
      const abort = new AbortController();
      request.current = abort;
      setStatus("streaming");
      setJustFinished(false);
      try {
        if (beforeRequest.current && !(await beforeRequest.current())) {
          throw new Error(
            "Your latest changes could not be saved, so the assistant did not start.",
          );
        }
        const response = await fetch("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: abort.signal,
        });
        if (!response.ok || !response.body) throw new Error(await refusalOf(response));
        for await (const event of eventsOf(response.body)) {
          setChat((current) => applyEvent(current, event));
          if (event.type === "tool_result" && event.changed) void refreshPage();
        }
      } catch (error) {
        if (!abort.signal.aborted) {
          setChat((current) => ({ ...current, error: messageOf(error) }));
        }
      } finally {
        if (request.current === abort) {
          request.current = null;
          setStatus("idle");
          setJustFinished(!abort.signal.aborted);
          const { conversationId } = chatRef.current;
          if (abort.signal.aborted && conversationId) {
            // A stopped answer may have left a tool running on the server, so the saved state is read back.
            window.setTimeout(() => void reload(conversationId).catch(() => {}), 1500);
          }
        }
      }
    },
    [refreshPage, reload],
  );

  const send = useCallback(
    (text: string, context: ContextItem[]) => {
      const conversationId = chatRef.current.conversationId ?? undefined;
      setChat((current) => withUserMessage(current, text, context));
      void stream({ type: "message", conversationId, text, context });
    },
    [stream],
  );

  const decide = useCallback(
    (decisions: Record<string, Decision>) => {
      const { conversationId } = chatRef.current;
      if (!conversationId || waitingCalls(chatRef.current).length === 0) return;
      setChat((current) => ({
        ...withCallStatuses(current, (call) => {
          if (call.status !== "pending") return call.status;
          return decisions[call.id] === "approve" ? "running" : "denied";
        }),
        error: null,
        notice: null,
      }));
      void stream({ type: "decision", conversationId, decisions });
    },
    [stream],
  );

  const stop = useCallback(() => request.current?.abort(), []);

  const newChat = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setStatus("idle");
    setJustFinished(false);
    setChat((current) => ({ ...emptyChat, usage: current.usage }));
  }, []);

  const openConversation = useCallback((conversationId: string) => {
    request.current?.abort();
    const abort = new AbortController();
    request.current = abort;
    setStatus("loading");
    setJustFinished(false);
    setChat((current) => ({ ...emptyChat, usage: current.usage, conversationId }));
    getAssistantConversation({ data: { conversationId } })
      .then((conversation) => {
        if (request.current !== abort) return;
        setChat((current) => ({
          ...current,
          title: conversation.title,
          messages: conversation.messages,
        }));
      })
      .catch((error: unknown) => {
        if (request.current !== abort) return;
        setChat((current) => ({ ...emptyChat, usage: current.usage, error: messageOf(error) }));
      })
      .finally(() => {
        if (request.current !== abort) return;
        request.current = null;
        setStatus("idle");
      });
  }, []);

  const usageKnown = chat.usage !== null;
  useEffect(() => {
    if (!open || usageKnown) return;
    getAssistantUsage()
      .then((usage) => setChat((current) => (current.usage ? current : { ...current, usage })))
      .catch(() => {});
  }, [open, usageKnown]);

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (!justFinished) return;
    const timeout = window.setTimeout(() => setJustFinished(false), celebrationMs);
    return () => window.clearTimeout(timeout);
  }, [justFinished]);

  const mood = assistantMood(chat, status, justFinished);

  const toggle = useCallback(() => setOpen((current) => !current), []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat) {
        return;
      }
      if (event.key.toLowerCase() !== toggleShortcutKey) return;
      event.preventDefault();
      toggle();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggle]);

  const setBeforeRequest = useCallback((prepare: (() => Promise<boolean>) | null) => {
    beforeRequest.current = prepare;
  }, []);

  const value = useMemo<AssistantValue>(
    () => ({
      enabled: true,
      open,
      setOpen,
      toggle,
      revision,
      setBeforeRequest,
      chat,
      status,
      mood,
      send,
      decide,
      stop,
      newChat,
      openConversation,
    }),
    [
      open,
      toggle,
      revision,
      setBeforeRequest,
      chat,
      status,
      mood,
      send,
      decide,
      stop,
      newChat,
      openConversation,
    ],
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function AssistantProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  if (!enabled) return children;
  return <ActiveAssistant>{children}</ActiveAssistant>;
}
