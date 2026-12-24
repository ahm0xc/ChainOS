import type { JsonValue } from "../../graph.ts";

const message = {
  messageId: 43,
  chatId: 123456789,
  text: "Thanks, your order is on its way.",
  date: "2026-01-15T09:30:05.000Z",
  file: null,
} satisfies JsonValue;

const update = {
  updateId: 815204301,
  type: "message",
  chatId: 123456789,
  chat: { id: 123456789, type: "private", title: null, username: "janedoe" },
  from: {
    id: 123456789,
    username: "janedoe",
    firstName: "Jane",
    lastName: "Doe",
    languageCode: "en",
    isBot: false,
  },
  messageId: 42,
  text: "/start hello",
  command: "/start",
  args: "hello",
  callbackQueryId: null,
  callbackData: null,
  file: null,
  date: "2026-01-15T09:30:00.000Z",
  update: {
    update_id: 815204301,
    message: {
      message_id: 42,
      chat: { id: 123456789, type: "private", username: "janedoe" },
      date: 1768469400,
      text: "/start hello",
    },
  },
} satisfies JsonValue;

export const telegramSamples = {
  update,
  message,
  edit: { ...message, modified: true },
  delete: { chatId: 123456789, messageId: 43, deleted: true },
  answer: { callbackQueryId: "4382bfdwdsb323b2d9", answered: true },
  action: { chatId: 123456789, action: "typing", sent: true },
  download: {
    fileId: "AwACAgIAAxkBAAIBY2",
    file: { name: "file_0.ogg", mimeType: "audio/ogg", size: 18234 },
  },
  chat: {
    id: -1001234567890,
    type: "supergroup",
    title: "Support",
    username: null,
    firstName: null,
    lastName: null,
    bio: null,
    description: "Questions about orders",
    isForum: false,
    pinnedMessageId: null,
  },
} satisfies Record<string, JsonValue>;
