import type { JsonValue } from "../../graph.ts";
import { isRecord, numberOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { fileInfoOf } from "./files.ts";
import { chatIdOf, optionalTextOf } from "./input.ts";

export const eventChoices = [
  "messages",
  "commands",
  "callbacks",
  "edited_messages",
  "channel_posts",
  "all",
] as const;

export type EventChoice = (typeof eventChoices)[number];

const updateTypes: Record<Exclude<EventChoice, "all">, string> = {
  messages: "message",
  commands: "message",
  callbacks: "callback_query",
  edited_messages: "edited_message",
  channel_posts: "channel_post",
};

const commandPattern = /^\/(\w{1,64})(?:@(\w{1,64}))?(?:\s+([\s\S]*))?$/;

// An empty list asks Telegram for its default set. Leaving the list out would keep the previous one.
export function allowedUpdatesOf(events: EventChoice) {
  return events === "all" ? [] : [updateTypes[events]];
}

export function isSameSecret(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function listOf(value: JsonValue | undefined) {
  return (optionalTextOf(value) ?? "")
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function commandNamesOf(value: JsonValue | undefined) {
  return listOf(value).map((item) => item.replace(/^\//, "").split("@")[0]!.toLowerCase());
}

export function chatFilterOf(value: JsonValue | undefined) {
  return listOf(value).map((item) => String(chatIdOf(item)).toLowerCase());
}

function recordOf(value: JsonValue | undefined): JsonRecord | null {
  return isRecord(value) ? value : null;
}

function chatOf(chat: JsonRecord | null) {
  if (!chat) return null;
  return {
    id: numberOf(chat.id),
    type: stringOf(chat.type),
    title: stringOf(chat.title),
    username: stringOf(chat.username),
  };
}

function userOf(user: JsonRecord | null) {
  if (!user) return null;
  return {
    id: numberOf(user.id),
    username: stringOf(user.username),
    firstName: stringOf(user.first_name),
    lastName: stringOf(user.last_name),
    languageCode: stringOf(user.language_code),
    isBot: user.is_bot === true,
  };
}

function commandOf(type: string, text: string | null) {
  if (type === "callback_query") return null;
  const match = commandPattern.exec(text ?? "");
  if (!match) return null;
  return {
    name: match[1]!.toLowerCase(),
    bot: match[2]?.toLowerCase() ?? null,
    args: (match[3] ?? "").trim(),
  };
}

export function updateOf(body: JsonValue) {
  if (!isRecord(body) || numberOf(body.update_id) === null) return null;
  const type = Object.keys(body).find((key) => key !== "update_id" && isRecord(body[key]));
  if (!type) return null;
  const content = body[type] as JsonRecord;
  const isCallback = type === "callback_query";
  const message = isCallback ? recordOf(content.message) : content;
  const chat = chatOf(recordOf(message?.chat));
  const text = stringOf(message?.text) ?? stringOf(message?.caption);
  const command = commandOf(type, text);
  const date = numberOf(message?.date);
  return {
    commandBot: command?.bot ?? null,
    payload: {
      updateId: numberOf(body.update_id),
      type,
      chatId: chat?.id ?? null,
      chat,
      from: userOf(recordOf(content.from) ?? recordOf(content.user)),
      messageId: numberOf(message?.message_id),
      text,
      command: command ? `/${command.name}` : null,
      args: command?.args ?? null,
      callbackQueryId: isCallback ? stringOf(content.id) : null,
      callbackData: isCallback ? stringOf(content.data) : null,
      file: message ? fileInfoOf(message) : null,
      date: date ? new Date(date * 1000).toISOString() : null,
      update: body,
    },
  };
}

export type TelegramUpdate = NonNullable<ReturnType<typeof updateOf>>;

export function isWanted(
  { payload, commandBot }: TelegramUpdate,
  filter: {
    events: EventChoice;
    commands: string[];
    chats: string[];
    botUsername: string | null;
  },
) {
  if (filter.events !== "all" && payload.type !== updateTypes[filter.events]) return false;
  if (filter.chats.length > 0) {
    const username = payload.chat?.username ? `@${payload.chat.username.toLowerCase()}` : null;
    const isListed =
      filter.chats.includes(String(payload.chatId)) ||
      (username !== null && filter.chats.includes(username));
    if (!isListed) return false;
  }
  if (filter.events !== "commands") return true;
  if (!payload.command) return false;
  if (commandBot && filter.botUsername && commandBot !== filter.botUsername) return false;
  return filter.commands.length === 0 || filter.commands.includes(payload.command.slice(1));
}
