import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireUser } from "~/lib/auth/session";

import { assistantEnabled } from "./config";
import { deleteConversation, findConversation, listConversations, loadRows } from "./conversations";
import { toViews } from "./messages";
import { usageOf } from "./usage";

async function requireAssistantUser() {
  if (!assistantEnabled) throw notFound();
  return requireUser();
}

export const getAssistantUsage = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireAssistantUser();
  return usageOf(user.id);
});

export const listAssistantConversations = createServerFn({ method: "GET" })
  .validator(
    z.object({
      search: z.string().trim().max(100).default(""),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireAssistantUser();
    return listConversations(user.id, { ...data, limit: 30 });
  });

export const getAssistantConversation = createServerFn({ method: "GET" })
  .validator(z.object({ conversationId: z.string().min(1).max(64) }))
  .handler(async ({ data }) => {
    const user = await requireAssistantUser();
    const conversation = await findConversation(user.id, data.conversationId);
    if (!conversation) throw notFound();
    return {
      id: conversation.id,
      title: conversation.title,
      messages: toViews(await loadRows(conversation.id)),
    };
  });

export const deleteAssistantConversation = createServerFn({ method: "POST" })
  .validator(z.object({ conversationId: z.string().min(1).max(64) }))
  .handler(async ({ data }) => {
    const user = await requireAssistantUser();
    await deleteConversation(user.id, data.conversationId);
  });
