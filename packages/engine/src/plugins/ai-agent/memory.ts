import type { PluginStorage } from "../contract.ts";
import { isRecord } from "../openrouter/api.ts";

export type MemoryMessage = { role: "user" | "assistant"; content: string };

export const maxSessionKeyLength = 150;
export const maxMemoryMessages = 200;

const maxMemoryBytes = 200 * 1024;

function keyOf(session: string) {
  return `memory:${session}`;
}

export function sessionOf(value: string) {
  const session = value.trim();
  if (session.length > maxSessionKeyLength) {
    throw new Error(`The memory key can be at most ${maxSessionKeyLength} characters long.`);
  }
  return session;
}

export async function loadMemory(storage: PluginStorage, session: string) {
  const stored = await storage.get(keyOf(session));
  const messages = isRecord(stored) && Array.isArray(stored.messages) ? stored.messages : [];
  return messages.flatMap((message): MemoryMessage[] => {
    if (!isRecord(message) || typeof message.content !== "string") return [];
    if (message.role !== "user" && message.role !== "assistant") return [];
    return [{ role: message.role, content: message.content }];
  });
}

export async function saveMemory(
  storage: PluginStorage,
  session: string,
  messages: MemoryMessage[],
  limit: number,
) {
  let kept = messages.slice(-limit);
  while (kept.length > 0 && Buffer.byteLength(JSON.stringify(kept)) > maxMemoryBytes) {
    kept = kept.slice(1);
  }
  await storage.set(keyOf(session), { messages: kept, updatedAt: new Date().toISOString() });
  return kept.length;
}
