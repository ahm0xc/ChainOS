import { and, asc, desc, eq, lt, sql } from "drizzle-orm";

import { db } from "~/lib/db";
import { assistantConversation, assistantMessage } from "~/lib/db/schema";
import type { AssistantToolCall } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";

export type MessageRow = typeof assistantMessage.$inferSelect;

type NewMessage = Omit<typeof assistantMessage.$inferInsert, "id" | "createdAt"> & { id?: string };

const maxTitleChars = 60;

export function titleOf(text: string) {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= maxTitleChars) return line;
  return `${line.slice(0, maxTitleChars - 1).trimEnd()}…`;
}

export async function findConversation(userId: string, id: string) {
  const [found] = await db
    .select()
    .from(assistantConversation)
    .where(and(eq(assistantConversation.id, id), eq(assistantConversation.userId, userId)));
  return found ?? null;
}

export async function createConversation(userId: string, title: string) {
  const conversation = { id: uuidv7(), userId, title };
  await db.insert(assistantConversation).values(conversation);
  return conversation;
}

export async function touchConversation(id: string) {
  await db
    .update(assistantConversation)
    .set({ updatedAt: new Date() })
    .where(eq(assistantConversation.id, id));
}

export async function listConversations(
  userId: string,
  { search, offset, limit }: { search: string; offset: number; limit: number },
) {
  const pattern = `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  const rows = await db
    .select({
      id: assistantConversation.id,
      title: assistantConversation.title,
      updatedAt: assistantConversation.updatedAt,
    })
    .from(assistantConversation)
    .where(
      and(
        eq(assistantConversation.userId, userId),
        search ? sql`${assistantConversation.title} like ${pattern} escape '\\'` : undefined,
      ),
    )
    .orderBy(desc(assistantConversation.updatedAt), desc(assistantConversation.id))
    .limit(limit + 1)
    .offset(offset);
  return {
    conversations: rows
      .slice(0, limit)
      .map((row) => ({ ...row, updatedAt: row.updatedAt.getTime() })),
    hasMore: rows.length > limit,
  };
}

export async function deleteConversation(userId: string, id: string) {
  await db
    .delete(assistantConversation)
    .where(and(eq(assistantConversation.id, id), eq(assistantConversation.userId, userId)));
}

export async function pruneConversations(before: Date) {
  await db.delete(assistantConversation).where(lt(assistantConversation.updatedAt, before));
}

export function loadRows(conversationId: string) {
  return db
    .select()
    .from(assistantMessage)
    .where(eq(assistantMessage.conversationId, conversationId))
    .orderBy(asc(assistantMessage.id));
}

export async function addMessage(message: NewMessage) {
  const id = message.id ?? uuidv7();
  await db.insert(assistantMessage).values({ ...message, id });
  return id;
}

export async function setToolCalls(messageId: string, toolCalls: AssistantToolCall[]) {
  await db.update(assistantMessage).set({ toolCalls }).where(eq(assistantMessage.id, messageId));
}

export function unresolvedCalls(rows: MessageRow[]) {
  const settled = new Set(rows.map((row) => row.toolCallId));
  return rows.flatMap((row) =>
    (row.toolCalls ?? [])
      .filter((call) => !settled.has(call.id))
      .map((call) => ({ messageId: row.id, call })),
  );
}
