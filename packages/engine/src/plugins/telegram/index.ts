import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, PluginFiles, WebhookParseResult } from "../contract.ts";
import { formDataOf } from "../elevenlabs/api.ts";
import { isFileValue, megabytesOf } from "../files.ts";
import { newWebhookSecret, savedSecretOf } from "../webhook-secret.ts";
import {
  apiBase,
  callTelegram,
  failureOf,
  isRecord,
  numberOf,
  stringOf,
  tokenOf,
  withoutToken,
} from "./api.ts";
import type { JsonRecord, TelegramCall } from "./api.ts";
import { fileInfoOf, maxDownloadBytes, mimeTypeOfName } from "./files.ts";
import {
  chatIdOf,
  isBlank,
  buttonsOf,
  keyboardOf,
  limitedText,
  maxCaptionLength,
  maxTextLength,
  messageIdOf,
  optionalTextOf,
  parseModeParams,
  parseModes,
  requireText,
} from "./input.ts";
import {
  actionOutput,
  answerOutput,
  chatOutput,
  deleteOutput,
  downloadOutput,
  editOutput,
  messageOutput,
  updateOutput,
} from "./outputs.ts";
import { telegramSamples } from "./samples.ts";
import { telegramSetup } from "./setup.ts";
import {
  allowedUpdatesOf,
  chatFilterOf,
  commandNamesOf,
  eventChoices,
  isSameSecret,
  isWanted,
  updateOf,
} from "./webhook.ts";

const yesNo = ["no", "yes"] as const;
const fileKinds = ["photo", "document", "audio", "video", "voice", "animation"] as const;
const chatActions = [
  "typing",
  "upload_photo",
  "record_video",
  "upload_video",
  "record_voice",
  "upload_voice",
  "upload_document",
  "choose_sticker",
  "find_location",
  "record_video_note",
  "upload_video_note",
] as const;

const maxUploadBytes = 50 * 1024 * 1024;
const maxPhotoBytes = 10 * 1024 * 1024;
const formOverheadBytes = 64 * 1024;
const maxAnswerLength = 200;
const fileTimeoutMs = 120_000;

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const chatIdField: FieldSpec = {
  kind: "text",
  name: "chatId",
  label: "Chat ID",
  placeholder: "{{ trigger.chatId }}",
  help: "A number, negative for groups, or @channelusername.",
};

const messageIdField: FieldSpec = {
  kind: "text",
  name: "messageId",
  label: "Message ID",
  placeholder: "{{ nodes.telegram_1.messageId }}",
};

const parseModeField: FieldSpec = {
  kind: "select",
  name: "parseMode",
  label: "Formatting",
  options: [
    { value: "none", label: "Plain text" },
    { value: "HTML", label: "HTML" },
    { value: "MarkdownV2", label: "MarkdownV2" },
  ],
};

const buttonsField: FieldSpec = {
  kind: "textarea",
  name: "buttons",
  label: "Buttons",
  rows: 3,
  placeholder: "Approve | approve\nOpen order | https://example.com/orders/1",
  help: "Optional. One button per line as Label | data or Label | link. For several buttons in a row, use a JSON list of rows.",
};

const silentField: FieldSpec = {
  kind: "select",
  name: "silent",
  label: "Send silently",
  help: "The message arrives without a sound.",
  options: yesNoOptions,
};

const chatConfig = { chatId: z.json().default("") };

const messageDocs = "{ messageId, chatId, text, date, file }";

function requireChat(config: Record<string, JsonValue>) {
  return isBlank(config.chatId) ? "Enter a chat ID." : null;
}

function requireMessage(config: Record<string, JsonValue>) {
  return requireChat(config) ?? (isBlank(config.messageId) ? "Enter a message ID." : null);
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function sentMessageOf(body: JsonValue) {
  const message = isRecord(body) ? body : {};
  const chat = isRecord(message.chat) ? message.chat : {};
  const date = numberOf(message.date);
  return {
    messageId: numberOf(message.message_id),
    chatId: numberOf(chat.id),
    text: stringOf(message.text) ?? stringOf(message.caption),
    date: date ? new Date(date * 1000).toISOString() : null,
    file: fileInfoOf(message),
  };
}

function chatInfoOf(body: JsonValue) {
  const chat: JsonRecord = isRecord(body) ? body : {};
  const pinned = isRecord(chat.pinned_message) ? chat.pinned_message : {};
  return {
    id: numberOf(chat.id),
    type: stringOf(chat.type),
    title: stringOf(chat.title),
    username: stringOf(chat.username),
    firstName: stringOf(chat.first_name),
    lastName: stringOf(chat.last_name),
    bio: stringOf(chat.bio),
    description: stringOf(chat.description),
    isForum: chat.is_forum === true,
    pinnedMessageId: numberOf(pinned.message_id),
  };
}

function fileIdOf(value: JsonValue | undefined) {
  if (isRecord(value)) {
    const fileId = stringOf(value.fileId);
    if (fileId) return fileId;
    throw new Error("Pass a Telegram file ID, such as {{ trigger.file.fileId }}.");
  }
  return requireText(value, "Enter a file ID.");
}

async function uploadOf(
  value: JsonValue | undefined,
  kind: (typeof fileKinds)[number],
  limits: EngineLimits,
  files: PluginFiles,
) {
  if (!isFileValue(value)) return null;
  const maxBytes = Math.min(
    kind === "photo" ? maxPhotoBytes : maxUploadBytes,
    limits.maxHttpRequestBytes - formOverheadBytes,
  );
  if (value.size > maxBytes) {
    throw new Error(
      `${value.name || "The file"} is larger than ${megabytesOf(maxBytes)} MB, which is the most this node can send as a ${kind}.`,
    );
  }
  return {
    name: value.name || kind,
    mimeType: value.mimeType || "application/octet-stream",
    bytes: await files.bytes(value, maxBytes),
  };
}

async function webhookUrlOfBot(call: Omit<TelegramCall, "method">) {
  const info = await callTelegram({ ...call, method: "getWebhookInfo" });
  return isRecord(info) ? (stringOf(info.url) ?? "") : "";
}

export const telegramPlugin = definePlugin({
  id: "telegram",
  name: "Telegram",
  description: "Run a Telegram bot that reads and sends messages, files and buttons.",
  icon: "PaperPlaneTilt",
  hosts: ["api.telegram.org"],
  installs: {
    bot: {
      label: "Telegram bot",
      description: "A bot created with BotFather.",
      setupGuide: "/general/plugins/telegram/#set-up",
      setup: telegramSetup,
      fields: [{ kind: "secret", name: "token", label: "Bot token" }],
      test: async ({ values, http, signal }) => {
        const me = await callTelegram({ http, values, method: "getMe", signal });
        const username = isRecord(me) ? stringOf(me.username) : null;
        return username ? `@${username}` : "The bot token works.";
      },
    },
  },
  triggers: {
    update: {
      kind: "webhook",
      label: "Telegram Update",
      description:
        "Start the workflow when someone messages your bot or presses one of its buttons.",
      keyPrefix: "telegram_update",
      install: "bot",
      docs: {
        result:
          "{ updateId, type, chatId, chat, from, messageId, text, command, args, callbackQueryId, callbackData, file, date, update }. Runs only while the workflow is published and on. A bot sends its updates to one address, so only one trigger can use each bot. Telegram needs a public HTTPS address and can deliver an update twice, so use updateId to skip repeats.",
      },
      output: updateOutput,
      sample: telegramSamples.update,
      config: z.object({
        events: z.enum(eventChoices).default("messages"),
        commands: z.json().default(""),
        chats: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          help: "Every update leaves out reactions and member changes, which Telegram does not send by default.",
          options: [
            { value: "messages", label: "Messages" },
            { value: "commands", label: "Commands" },
            { value: "callbacks", label: "Button presses" },
            { value: "edited_messages", label: "Edited messages" },
            { value: "channel_posts", label: "Channel posts" },
            { value: "all", label: "Every update" },
          ],
        },
        {
          kind: "text",
          name: "commands",
          label: "Commands",
          placeholder: "/start, /help",
          help: "Optional. Leave empty for any command.",
          showWhen: { field: "events", equals: ["commands"] },
        },
        {
          kind: "textarea",
          name: "chats",
          label: "Only these chats",
          rows: 2,
          placeholder: "123456789, -1001234567890",
          help: "Optional. Chat IDs separated by commas or lines. Leave empty for every chat.",
        },
      ],
      method: () => "POST",
      parse: ({ request, config, state }) => {
        const secret = savedSecretOf(state);
        const received = request.headers["x-telegram-bot-api-secret-token"];
        if (!secret || !received || !isSameSecret(received, secret)) {
          return answerOf(401, { error: "The secret token is missing or wrong." });
        }
        const update = updateOf(request.body);
        const username = isRecord(state) ? stringOf(state.username) : null;
        const isMatch =
          update !== null &&
          isWanted(update, {
            events: config.events,
            commands: commandNamesOf(config.commands),
            chats: chatFilterOf(config.chats),
            botUsername: username?.toLowerCase() ?? null,
          });
        if (!isMatch) return answerOf(200, { skipped: true });
        return { payload: update.payload };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        chatFilterOf(config.chats);
        const call = { http, values: installed, signal };
        const current = await webhookUrlOfBot(call);
        if (current && current !== webhookUrl) {
          throw new Error(
            "This bot already sends its updates to another workflow or service. A bot can only send them to one, so turn that one off or use a separate bot.",
          );
        }
        const me = await callTelegram({ ...call, method: "getMe" });
        const secret = newWebhookSecret();
        await callTelegram({
          ...call,
          method: "setWebhook",
          request: {
            json: {
              url: webhookUrl,
              secret_token: secret,
              allowed_updates: allowedUpdatesOf(config.events),
            },
          },
        });
        return { secret, username: isRecord(me) ? stringOf(me.username) : null };
      },
      disable: async ({ installed, http, signal, webhookUrl }) => {
        const call = { http, values: installed, signal };
        if ((await webhookUrlOfBot(call)) !== webhookUrl) return;
        await callTelegram({ ...call, method: "deleteWebhook" });
      },
    },
  },
  actions: {
    send_message: {
      label: "Send Message",
      description: "Send a message to a chat, with optional buttons.",
      keyPrefix: "telegram",
      install: "bot",
      docs: { result: `${messageDocs} of the sent message.` },
      output: messageOutput,
      sample: telegramSamples.message,
      config: z.object({
        ...chatConfig,
        text: z.json().default(""),
        parseMode: z.enum(parseModes).default("none"),
        buttons: z.json().default(""),
        replyToMessageId: z.json().default(""),
        silent: z.enum(yesNo).default("no"),
        disablePreview: z.enum(yesNo).default("no"),
      }),
      fields: [
        chatIdField,
        {
          kind: "textarea",
          name: "text",
          label: "Message",
          rows: 5,
          placeholder: "You said: {{ trigger.text }}",
          help: `Up to ${maxTextLength} characters.`,
        },
        parseModeField,
        buttonsField,
        {
          kind: "text",
          name: "replyToMessageId",
          label: "Reply to message",
          placeholder: "{{ trigger.messageId }}",
          help: "Optional. The ID of a message in the same chat.",
        },
        silentField,
        {
          kind: "select",
          name: "disablePreview",
          label: "Hide link previews",
          options: yesNoOptions,
        },
      ],
      validate: (config) =>
        requireChat(config) ?? (isBlank(config.text) ? "Enter a message." : null),
      run: async ({ config, installed, http, signal, node, evaluate }) => {
        const chatId = chatIdOf(config.chatId);
        const text = textOf(config.text);
        if (!text.trim()) throw new Error("Enter a message.");
        limitedText(text, { label: "message", max: maxTextLength, parseMode: config.parseMode });
        const keyboard = keyboardOf(await buttonsOf(node.config.buttons, config.buttons, evaluate));
        const body = await callTelegram({
          http,
          values: installed,
          signal,
          method: "sendMessage",
          request: {
            json: {
              chat_id: chatId,
              text,
              ...parseModeParams(config.parseMode),
              ...(keyboard ? { reply_markup: keyboard } : {}),
              ...(isBlank(config.replyToMessageId)
                ? {}
                : {
                    reply_parameters: { message_id: messageIdOf(config.replyToMessageId) },
                  }),
              ...(config.silent === "yes" ? { disable_notification: true } : {}),
              ...(config.disablePreview === "yes"
                ? { link_preview_options: { is_disabled: true } }
                : {}),
            },
          },
        });
        return { output: sentMessageOf(body) };
      },
    },
    send_file: {
      label: "Send File",
      description: "Send a photo, document, audio, video, voice note or animation.",
      keyPrefix: "telegram_file",
      install: "bot",
      docs: {
        result: `${messageDocs} of the sent message. File takes a file from an earlier node, a public link or a Telegram file ID. Uploads can be up to 50 MB, or 10 MB for photos, within the server's request limit.`,
      },
      output: messageOutput,
      sample: telegramSamples.message,
      config: z.object({
        ...chatConfig,
        kind: z.enum(fileKinds).default("document"),
        file: z.json().default(""),
        caption: z.json().default(""),
        parseMode: z.enum(parseModes).default("none"),
        buttons: z.json().default(""),
        silent: z.enum(yesNo).default("no"),
      }),
      fields: [
        chatIdField,
        {
          kind: "select",
          name: "kind",
          label: "Send as",
          options: [
            { value: "photo", label: "Photo" },
            { value: "document", label: "Document" },
            { value: "audio", label: "Audio" },
            { value: "video", label: "Video" },
            { value: "voice", label: "Voice note" },
            { value: "animation", label: "Animation" },
          ],
        },
        {
          kind: "text",
          name: "file",
          label: "File",
          placeholder: "{{ nodes.drive_download_1.file }}",
          help: "A file from an earlier node, a public link or a Telegram file ID.",
        },
        {
          kind: "textarea",
          name: "caption",
          label: "Caption",
          rows: 2,
          help: `Optional. Up to ${maxCaptionLength} characters.`,
        },
        parseModeField,
        buttonsField,
        silentField,
      ],
      validate: (config) =>
        requireChat(config) ?? (isBlank(config.file) ? "Choose or pass a file." : null),
      run: async ({ config, installed, http, files, limits, signal, node, evaluate }) => {
        const chatId = chatIdOf(config.chatId);
        const caption = textOf(config.caption);
        limitedText(caption, {
          label: "caption",
          max: maxCaptionLength,
          parseMode: config.parseMode,
        });
        const keyboard = keyboardOf(await buttonsOf(node.config.buttons, config.buttons, evaluate));
        const options: JsonRecord = {
          ...(caption.trim() ? { caption, ...parseModeParams(config.parseMode) } : {}),
          ...(keyboard ? { reply_markup: keyboard } : {}),
          ...(config.silent === "yes" ? { disable_notification: true } : {}),
        };
        const upload = await uploadOf(config.file, config.kind, limits, files);
        let request: TelegramCall["request"];
        if (upload) {
          const form = formDataOf([
            ...Object.entries({ chat_id: chatId, ...options }).map(([name, value]) => ({
              name,
              value: textOf(value),
            })),
            { name: config.kind, file: upload },
          ]);
          request = {
            headers: { "Content-Type": form.contentType },
            bodyBytes: form.bytes,
            timeoutMs: fileTimeoutMs,
          };
        } else {
          request = {
            json: { chat_id: chatId, [config.kind]: fileIdOf(config.file), ...options },
            timeoutMs: fileTimeoutMs,
          };
        }
        const body = await callTelegram({
          http,
          values: installed,
          signal,
          method: `send${config.kind[0]!.toUpperCase()}${config.kind.slice(1)}`,
          request,
        });
        return { output: sentMessageOf(body) };
      },
    },
    edit_message: {
      label: "Edit Message",
      description: "Change the text and buttons of a message your bot sent.",
      keyPrefix: "telegram_edit",
      install: "bot",
      docs: {
        result:
          "{ messageId, chatId, text, date, file, modified }. Leaving Buttons empty removes the buttons. A message that already has this content is not an error, and modified is false.",
      },
      output: editOutput,
      sample: telegramSamples.edit,
      config: z.object({
        ...chatConfig,
        messageId: z.json().default(""),
        text: z.json().default(""),
        parseMode: z.enum(parseModes).default("none"),
        buttons: z.json().default(""),
      }),
      fields: [
        chatIdField,
        messageIdField,
        {
          kind: "textarea",
          name: "text",
          label: "New text",
          rows: 5,
          help: `Up to ${maxTextLength} characters.`,
        },
        parseModeField,
        { ...buttonsField, help: "Leave empty to remove the buttons." },
      ],
      validate: (config) =>
        requireMessage(config) ?? (isBlank(config.text) ? "Enter the new text." : null),
      run: async ({ config, installed, http, signal, node, evaluate }) => {
        const chatId = chatIdOf(config.chatId);
        const messageId = messageIdOf(config.messageId);
        const text = textOf(config.text);
        if (!text.trim()) throw new Error("Enter the new text.");
        limitedText(text, { label: "message", max: maxTextLength, parseMode: config.parseMode });
        const keyboard = keyboardOf(await buttonsOf(node.config.buttons, config.buttons, evaluate));
        const body = await callTelegram({
          http,
          values: installed,
          signal,
          method: "editMessageText",
          isAccepted: (description) => description.includes("message is not modified"),
          request: {
            json: {
              chat_id: chatId,
              message_id: messageId,
              text,
              ...parseModeParams(config.parseMode),
              ...(keyboard ? { reply_markup: keyboard } : {}),
            },
          },
        });
        return {
          output:
            body === null
              ? { messageId, chatId, text, date: null, file: null, modified: false }
              : { ...sentMessageOf(body), modified: true },
        };
      },
    },
    delete_message: {
      label: "Delete Message",
      description: "Delete a message from a chat.",
      keyPrefix: "telegram_delete",
      install: "bot",
      docs: {
        result:
          "{ chatId, messageId, deleted }. Telegram only lets a bot delete messages from the last 48 hours, and needs admin rights to delete other people's messages in groups.",
      },
      output: deleteOutput,
      sample: telegramSamples.delete,
      config: z.object({ ...chatConfig, messageId: z.json().default("") }),
      fields: [chatIdField, messageIdField],
      validate: requireMessage,
      run: async ({ config, installed, http, signal }) => {
        const chatId = chatIdOf(config.chatId);
        const messageId = messageIdOf(config.messageId);
        await callTelegram({
          http,
          values: installed,
          signal,
          method: "deleteMessage",
          request: { json: { chat_id: chatId, message_id: messageId } },
        });
        return { output: { chatId, messageId, deleted: true } };
      },
    },
    answer_callback: {
      label: "Answer Button Press",
      description: "Stop the loading spinner of a pressed button, and optionally show a notice.",
      keyPrefix: "telegram_answer",
      install: "bot",
      docs: {
        result:
          "{ callbackQueryId, answered }. Telegram only accepts an answer shortly after the press, so put this node early in the workflow.",
      },
      output: answerOutput,
      sample: telegramSamples.answer,
      config: z.object({
        callbackQueryId: z.json().default(""),
        text: z.json().default(""),
        showAlert: z.enum(yesNo).default("no"),
      }),
      fields: [
        {
          kind: "text",
          name: "callbackQueryId",
          label: "Button press ID",
          placeholder: "{{ trigger.callbackQueryId }}",
        },
        {
          kind: "text",
          name: "text",
          label: "Notice",
          help: `Optional. Up to ${maxAnswerLength} characters.`,
        },
        {
          kind: "select",
          name: "showAlert",
          label: "Show as alert",
          help: "Shows the notice in a box that has to be closed.",
          options: yesNoOptions,
        },
      ],
      validate: (config) => (isBlank(config.callbackQueryId) ? "Enter a button press ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const callbackQueryId = requireText(config.callbackQueryId, "Enter a button press ID.");
        const text = optionalTextOf(config.text);
        if (text) {
          limitedText(text, { label: "notice", max: maxAnswerLength, parseMode: "none" });
        }
        await callTelegram({
          http,
          values: installed,
          signal,
          method: "answerCallbackQuery",
          request: {
            json: {
              callback_query_id: callbackQueryId,
              ...(text ? { text } : {}),
              ...(config.showAlert === "yes" ? { show_alert: true } : {}),
            },
          },
        });
        return { output: { callbackQueryId, answered: true } };
      },
    },
    send_chat_action: {
      label: "Show Typing",
      description: "Show that the bot is typing or sending something.",
      keyPrefix: "telegram_typing",
      install: "bot",
      docs: {
        result:
          "{ chatId, action, sent }. Telegram shows it for about 5 seconds, or until the bot's next message.",
      },
      output: actionOutput,
      sample: telegramSamples.action,
      config: z.object({ ...chatConfig, action: z.enum(chatActions).default("typing") }),
      fields: [
        chatIdField,
        {
          kind: "select",
          name: "action",
          label: "Show",
          options: [
            { value: "typing", label: "Typing" },
            { value: "upload_photo", label: "Sending a photo" },
            { value: "record_video", label: "Recording a video" },
            { value: "upload_video", label: "Sending a video" },
            { value: "record_voice", label: "Recording a voice note" },
            { value: "upload_voice", label: "Sending a voice note" },
            { value: "upload_document", label: "Sending a document" },
            { value: "choose_sticker", label: "Choosing a sticker" },
            { value: "find_location", label: "Finding a location" },
            { value: "record_video_note", label: "Recording a video message" },
            { value: "upload_video_note", label: "Sending a video message" },
          ],
        },
      ],
      validate: requireChat,
      run: async ({ config, installed, http, signal }) => {
        const chatId = chatIdOf(config.chatId);
        await callTelegram({
          http,
          values: installed,
          signal,
          method: "sendChatAction",
          request: { json: { chat_id: chatId, action: config.action } },
        });
        return { output: { chatId, action: config.action, sent: true } };
      },
    },
    download_file: {
      label: "Download File",
      description: "Download a photo, voice note or document someone sent to the bot.",
      keyPrefix: "telegram_download",
      install: "bot",
      docs: {
        result:
          "{ fileId, file }. file can be passed to other nodes, such as speech to text or a vision model. Telegram lets bots download files up to 20 MB.",
      },
      output: downloadOutput,
      sample: telegramSamples.download,
      config: z.object({ fileId: z.json().default(""), filename: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "fileId",
          label: "File ID",
          placeholder: "{{ trigger.file.fileId }}",
          help: "The file ID, or the whole file of a Telegram update.",
        },
        {
          kind: "text",
          name: "filename",
          label: "Filename",
          help: "Optional. Telegram's name for the file is used when empty.",
        },
      ],
      validate: (config) => (isBlank(config.fileId) ? "Enter a file ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const fileId = fileIdOf(config.fileId);
        const source: JsonRecord = isRecord(config.fileId) ? config.fileId : {};
        const token = tokenOf(installed);
        const tooBig = `The file is larger than ${megabytesOf(maxDownloadBytes)} MB, which is the most a Telegram bot can download.`;
        const info = await callTelegram({
          http,
          values: installed,
          signal,
          method: "getFile",
          request: { json: { file_id: fileId } },
        }).catch((error: Error) => {
          throw error.message.includes("file is too big") ? new Error(tooBig) : error;
        });
        const record: JsonRecord = isRecord(info) ? info : {};
        if ((numberOf(record.file_size) ?? 0) > maxDownloadBytes) throw new Error(tooBig);
        const path = stringOf(record.file_path);
        if (!path) throw new Error("Telegram did not say where to download the file from.");
        const stored = path
          .split("/")
          .at(-1)!
          .replace(/\.oga$/i, ".ogg");
        const name = optionalTextOf(config.filename) ?? stringOf(source.name) ?? stored;
        const mimeType = stringOf(source.mimeType) ?? mimeTypeOfName(path);
        const response = await withoutToken(token, signal, () =>
          http.downloadFile(
            {
              url: `${apiBase}/file/bot${token}/${path.split("/").map(encodeURIComponent).join("/")}`,
              failOnErrorStatus: false,
              sameOrigin: true,
              timeoutMs: fileTimeoutMs,
            },
            { name, ...(mimeType ? { mimeType } : {}) },
          ),
        );
        if (response.status >= 400 || !response.file) {
          throw new Error(failureOf(response.status, response.body));
        }
        return { output: { fileId, file: response.file } };
      },
    },
    get_chat: {
      label: "Get Chat",
      description: "Look up a chat, group or channel.",
      keyPrefix: "telegram_chat",
      install: "bot",
      docs: {
        result:
          "{ id, type, title, username, firstName, lastName, bio, description, isForum, pinnedMessageId }.",
      },
      output: chatOutput,
      sample: telegramSamples.chat,
      config: z.object(chatConfig),
      fields: [chatIdField],
      validate: requireChat,
      run: async ({ config, installed, http, signal }) => {
        const body = await callTelegram({
          http,
          values: installed,
          signal,
          method: "getChat",
          request: { json: { chat_id: chatIdOf(config.chatId) } },
        });
        return { output: chatInfoOf(body) };
      },
    },
  },
});
