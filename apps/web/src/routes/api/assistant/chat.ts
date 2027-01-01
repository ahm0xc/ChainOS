import { createFileRoute } from "@tanstack/react-router";

import { sendDecision, sendMessage } from "~/lib/assistant/agent";
import { assistantEnabled, maxMessageChars } from "~/lib/assistant/config";
import { findConversation } from "~/lib/assistant/conversations";
import { isAbort } from "~/lib/assistant/provider";
import { chatRequestSchema } from "~/lib/assistant/types";
import type { AssistantEvent } from "~/lib/assistant/types";
import { limitMessage, takeMessage } from "~/lib/assistant/usage";
import { auth } from "~/lib/auth";

function refuse(status: number, error: string) {
  return Response.json({ error }, { status });
}

async function chat({ request }: { request: Request }) {
  if (!assistantEnabled) return refuse(404, "The assistant is not set up on this server.");
  // A JSON body cannot be sent from another site without a preflight, which this route never allows.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return refuse(415, "Send the message as JSON.");
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return refuse(401, "You are signed out. Sign in again to continue.");
  const userId = session.user.id;

  const parsed = chatRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(400, "That message could not be read.");
  const body = parsed.data;
  if (body.type === "message" && body.text.length > maxMessageChars) {
    return refuse(400, `Keep a message under ${maxMessageChars} characters.`);
  }

  const conversation = body.conversationId
    ? await findConversation(userId, body.conversationId)
    : null;
  if (body.conversationId && !conversation) return refuse(404, "That conversation is gone.");

  const taken = body.type === "message" ? await takeMessage(userId) : null;
  if (taken && !taken.allowed) return refuse(429, limitMessage(taken.usage));

  const encoder = new TextEncoder();
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort(), { once: true });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      function emit(event: AssistantEvent) {
        if (closed || abort.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      }

      try {
        if (body.type === "message" && taken) {
          await sendMessage({
            userId,
            conversation,
            text: body.text,
            context: body.context,
            usage: taken.usage,
            emit,
            signal: abort.signal,
          });
        }
        if (body.type === "decision") {
          await sendDecision({
            userId,
            conversationId: body.conversationId,
            decisions: body.decisions,
            emit,
            signal: abort.signal,
          });
        }
      } catch (error) {
        if (!isAbort(error)) {
          console.error("The assistant failed", error);
          emit({
            type: "error",
            message:
              error instanceof Error && error.message.startsWith("The AI provider")
                ? error.message
                : "The assistant ran into a problem. Try again.",
          });
        }
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          closed = true;
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

export const Route = createFileRoute("/api/assistant/chat")({
  server: { handlers: { POST: chat } },
});
