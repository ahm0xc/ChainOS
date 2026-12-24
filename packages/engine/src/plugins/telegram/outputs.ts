import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const text = (description?: string, example?: string) =>
  out.nullable(out.string(description, example));

const chatId = out.nullable(out.number("The ID of the chat.", 123456789));

const fileInfo: OutputShape = out.nullable(
  out.object(
    {
      fileId: out.string("Pass this to Download File or Send File."),
      type: out.string("photo, document, voice, audio, video and so on.", "voice"),
      name: text("The file name, when Telegram has one."),
      mimeType: text("The media type.", "audio/ogg"),
      size: out.nullable(out.number("The size in bytes.", 18234)),
    },
    "The attached file, or null.",
  ),
);

export const updateOutput = out.object(
  {
    updateId: out.number("The ID of the update. Use it to skip repeats.", 815204301),
    type: out.string("The kind of update.", "message"),
    chatId,
    chat: out.nullable(
      out.object(
        {
          id: chatId,
          type: text("private, group, supergroup or channel.", "private"),
          title: text("The name of a group or channel."),
          username: text("The public username of the chat."),
        },
        "The chat it happened in.",
      ),
    ),
    from: out.nullable(
      out.object(
        {
          id: out.nullable(out.number("The ID of the person.", 123456789)),
          username: text("Their username.", "janedoe"),
          firstName: text("Their first name.", "Jane"),
          lastName: text("Their last name."),
          languageCode: text("The language of their app.", "en"),
          isBot: out.boolean("Whether the sender is a bot."),
        },
        "Who sent it.",
      ),
    ),
    messageId: out.nullable(out.number("The ID of the message.", 42)),
    text: text("The text or caption of the message.", "/start hello"),
    command: text("The command, without the bot's name.", "/start"),
    args: text("The text after the command.", "hello"),
    callbackQueryId: text("Set for button presses. Pass it to Answer Button Press."),
    callbackData: text("The data of the pressed button."),
    file: fileInfo,
    date: text("When the message was sent, as an ISO date."),
    update: out.record("The update exactly as Telegram sent it."),
  },
  "The Telegram update.",
);

const messageShape = {
  messageId: out.nullable(out.number("The ID of the message.", 43)),
  chatId: out.unknown("The ID of the chat."),
  text: text("The text or caption as Telegram stored it."),
  date: text("When it was sent, as an ISO date."),
  file: fileInfo,
};

export const messageOutput = out.object(messageShape, "The message Telegram sent.");

export const editOutput = out.object(
  {
    ...messageShape,
    modified: out.boolean("false when the message already had this content."),
  },
  "The edited message.",
);

export const deleteOutput = out.object(
  {
    chatId: out.unknown("The ID of the chat."),
    messageId: out.number("The ID of the deleted message.", 43),
    deleted: out.boolean("Whether the message was deleted."),
  },
  "The deletion.",
);

export const answerOutput = out.object(
  {
    callbackQueryId: out.string("The button press that was answered."),
    answered: out.boolean("Whether the press was answered."),
  },
  "The answer.",
);

export const actionOutput = out.object(
  {
    chatId: out.unknown("The ID of the chat."),
    action: out.string("The action that was shown.", "typing"),
    sent: out.boolean("Whether Telegram showed it."),
  },
  "The chat action.",
);

export const downloadOutput = out.object(
  {
    fileId: out.string("The ID of the file in Telegram."),
    file: out.file("The downloaded file."),
  },
  "The downloaded file.",
);

export const chatOutput = out.object(
  {
    id: chatId,
    type: text("private, group, supergroup or channel.", "supergroup"),
    title: text("The name of a group or channel."),
    username: text("The public username."),
    firstName: text("The first name, for private chats."),
    lastName: text("The last name, for private chats."),
    bio: text("The bio, for private chats."),
    description: text("The description of a group or channel."),
    isForum: out.boolean("Whether the group has topics."),
    pinnedMessageId: out.nullable(out.number("The most recent pinned message.", 7)),
  },
  "The chat.",
);
