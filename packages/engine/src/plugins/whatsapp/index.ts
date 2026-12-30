import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { isFileValue } from "../files.ts";
import {
  businessAccountIdOf,
  callGraph,
  failureOf,
  graphHost,
  mediaHost,
  phoneNumberIdOf,
  recordOf,
  recordsOf,
  stringOf,
  tokenOf,
  withoutSecrets,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  extensionOfMimeType,
  fileTimeoutMs,
  mediaKinds,
  mediaSourceOf,
  mimeTypeOfName,
} from "./files.ts";
import type { MediaKind } from "./files.ts";
import {
  buttonVariablesOf,
  buttonVariableSourceOf,
  choiceSourceOf,
  interactiveOf,
  isBlank,
  languageOf,
  limitedText,
  locationOf,
  maxButtons,
  maxButtonTitle,
  maxCaptionLength,
  maxRows,
  maxTextLength,
  mediaIdOf,
  messageIdOf,
  optionalTextOf,
  recipientOf,
  requireText,
  sendersOf,
  textParametersOf,
  variableSourceOf,
} from "./input.ts";
import {
  downloadOutput,
  eventOutput,
  messageOutput,
  reactionOutput,
  readOutput,
  templatesOutput,
} from "./outputs.ts";
import { whatsappSamples } from "./samples.ts";
import { whatsappSetup } from "./setup.ts";
import {
  challengeOf,
  eventChoices,
  eventsOf,
  isSigned,
  isWanted,
  registerWebhook,
  unregisterWebhook,
} from "./webhook.ts";

const yesNo = ["no", "yes"] as const;
const headerTypes = ["none", "text", "image", "video", "document"] as const;
const buttonTypes = ["reply", "list", "link"] as const;
const templateStatuses = ["all", "APPROVED", "PENDING", "REJECTED"] as const;
const captionKinds: MediaKind[] = ["image", "video", "document"];
const maxTemplates = 1000;
const templatePageSize = 100;
const maxTemplatePages = 50;

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const toField: FieldSpec = {
  kind: "text",
  name: "to",
  label: "To",
  placeholder: "{{ trigger.from }}",
  help: "A phone number with its country code, such as +1 555 010 0000.",
};

const messageIdField: FieldSpec = {
  kind: "text",
  name: "messageId",
  label: "Message ID",
  placeholder: "{{ trigger.messageId }}",
};

const replyField: FieldSpec = {
  kind: "text",
  name: "replyToMessageId",
  label: "Reply to message",
  placeholder: "{{ trigger.messageId }}",
  help: "Optional. The ID of a message in the same chat.",
};

const windowHelp =
  "Only works within 24 hours of the person's last message. Otherwise use Send Template.";

const recipientConfig = { to: z.json().default("") };

const messageDocs = "{ messageId, to, waId, messageStatus }";

function requireTo(config: Record<string, JsonValue>) {
  return isBlank(config.to) ? "Enter the phone number to send to." : null;
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function contextOf(replyToMessageId: JsonValue): JsonRecord {
  return isBlank(replyToMessageId)
    ? {}
    : { context: { message_id: messageIdOf(replyToMessageId) } };
}

type SendContext = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

function postMessage({ http, installed, signal }: SendContext, json: JsonRecord) {
  return callGraph({
    http,
    values: installed,
    signal,
    method: "POST",
    path: `${phoneNumberIdOf(installed)}/messages`,
    request: { json: { messaging_product: "whatsapp", ...json } },
  });
}

async function sendMessage(
  context: SendContext,
  to: JsonValue,
  type: string,
  content: JsonValue,
  extra: JsonRecord = {},
) {
  const recipient = recipientOf(to);
  const body = await postMessage(context, {
    recipient_type: "individual",
    ...recipient,
    type,
    [type]: content,
    ...extra,
  });
  const [message] = recordsOf(body.messages);
  const [contact] = recordsOf(body.contacts);
  return {
    messageId: stringOf(message?.id),
    to: "to" in recipient ? recipient.to : recipient.recipient,
    waId: stringOf(contact?.wa_id),
    messageStatus: stringOf(message?.message_status),
  };
}

function templateOf(value: JsonValue) {
  const template = recordOf(value);
  return {
    id: stringOf(template.id),
    name: stringOf(template.name),
    language: stringOf(template.language),
    status: stringOf(template.status),
    category: stringOf(template.category),
    components: recordsOf(template.components),
  };
}

function templateLimitOf(value: JsonValue) {
  const limit = Number(optionalTextOf(value) ?? templatePageSize);
  if (!Number.isInteger(limit) || limit < 1 || limit > maxTemplates) {
    throw new Error(`Limit must be a whole number from 1 to ${maxTemplates}.`);
  }
  return limit;
}

export const whatsappPlugin = definePlugin({
  id: "whatsapp",
  name: "WhatsApp Business",
  description: "Receive and send WhatsApp messages, templates, media and buttons.",
  icon: "PaperPlaneTilt",
  hosts: [graphHost, mediaHost],
  installs: {
    account: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${tokenOf(values)}` } }),
      label: "WhatsApp Business account",
      description: "A phone number on the WhatsApp Business Cloud API.",
      setupGuide: "/plugins/whatsapp/#set-up",
      setup: whatsappSetup,
      fields: [
        { kind: "secret", name: "accessToken", label: "Access token" },
        { kind: "text", name: "phoneNumberId", label: "Phone number ID", redact: false },
        {
          kind: "text",
          name: "businessAccountId",
          label: "WhatsApp Business Account ID",
          redact: false,
        },
        { kind: "secret", name: "appSecret", label: "App secret" },
      ],
      test: async ({ values, http, signal }) => {
        const phone = await callGraph({
          http,
          values,
          signal,
          path: phoneNumberIdOf(values),
          request: { query: { fields: "display_phone_number,verified_name" } },
        });
        const found = [stringOf(phone.display_phone_number), stringOf(phone.verified_name)];
        return found.filter(Boolean).join(", ") || "The access token works.";
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "WhatsApp Event",
      description: "Start the workflow when someone messages your number or a message changes.",
      keyPrefix: "whatsapp_event",
      install: "account",
      docs: {
        result:
          "{ eventType, messageId, from, fromUserId, name, type, text, buttonId, buttonTitle, file, location, replyToMessageId, timestamp, status, recipient, errorCode, errorMessage, conversation, pricing, events, raw }. Runs only while the workflow is published and on. When Meta batches several events, the fields describe the first one and events lists all of them. Meta can deliver an event twice, so use messageId to skip repeats.",
      },
      output: eventOutput,
      sample: whatsappSamples.event,
      config: z.object({
        events: z.enum(eventChoices).default("messages"),
        senders: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "messages", label: "Incoming messages" },
            { value: "replies", label: "Button and list replies" },
            { value: "statuses", label: "Message status updates" },
            { value: "all", label: "Everything" },
          ],
        },
        {
          kind: "textarea",
          name: "senders",
          label: "Only these senders",
          rows: 2,
          placeholder: "+1 555 010 0000",
          help: "Optional. Phone numbers separated by commas or lines. For status updates, the recipient is matched.",
        },
      ],
      method: () => "ANY",
      parse: async ({ request, config, installed }) => {
        if (request.method === "GET") {
          const challenge = await challengeOf(request.query, installed);
          if (challenge === null) return answerOf(403, { error: "The verify token is wrong." });
          return {
            response: {
              status: 200,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
              body: challenge,
            },
          };
        }
        if (request.method !== "POST") {
          return answerOf(405, { error: "This webhook only accepts GET and POST requests." });
        }
        if (!(await isSigned(request, installed))) {
          return answerOf(401, { error: "The signature is missing or wrong." });
        }
        const filter = { events: config.events, senders: sendersOf(config.senders) };
        const events = eventsOf(request.body, installed?.phoneNumberId).filter((event) =>
          isWanted(event, filter),
        );
        const [first] = events;
        if (!first) return answerOf(200, { skipped: true });
        return {
          payload: { ...first, events, raw: request.body },
          response: { status: 200, headers: {}, body: { received: true } },
        };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        sendersOf(config.senders);
        await registerWebhook({ http, installed, signal, webhookUrl });
      },
      disable: async ({ installed, http, signal, webhookUrl }) => {
        await unregisterWebhook({ http, installed, signal, webhookUrl });
      },
    },
  },
  actions: {
    send_message: {
      label: "Send Message",
      description: "Send a text message to a WhatsApp number.",
      keyPrefix: "whatsapp",
      install: "account",
      docs: { result: `${messageDocs}. ${windowHelp}` },
      output: messageOutput,
      sample: whatsappSamples.message,
      config: z.object({
        ...recipientConfig,
        text: z.json().default(""),
        previewUrl: z.enum(yesNo).default("no"),
        replyToMessageId: z.json().default(""),
      }),
      fields: [
        toField,
        {
          kind: "textarea",
          name: "text",
          label: "Message",
          rows: 5,
          placeholder: "You said: {{ trigger.text }}",
          help: `Up to ${maxTextLength} characters. ${windowHelp}`,
        },
        { kind: "select", name: "previewUrl", label: "Show link preview", options: yesNoOptions },
        replyField,
      ],
      validate: (config) => requireTo(config) ?? (isBlank(config.text) ? "Enter a message." : null),
      run: async ({ config, installed, http, signal }) => {
        const text = textOf(config.text);
        if (!text.trim()) throw new Error("Enter a message.");
        limitedText(text, "message", maxTextLength);
        const output = await sendMessage(
          { http, installed, signal },
          config.to,
          "text",
          { body: text, preview_url: config.previewUrl === "yes" },
          contextOf(config.replyToMessageId),
        );
        return { output };
      },
    },
    send_template: {
      label: "Send Template",
      description: "Send an approved template, the only way to message someone after 24 hours.",
      keyPrefix: "whatsapp_template",
      install: "account",
      docs: {
        result: `${messageDocs}. Templates are the only messages that can be sent outside the 24 hour customer service window.`,
      },
      output: messageOutput,
      sample: whatsappSamples.message,
      config: z.object({
        ...recipientConfig,
        template: z.json().default(""),
        language: z.json().default("en_US"),
        bodyVariables: z.json().default(""),
        headerType: z.enum(headerTypes).default("none"),
        headerText: z.json().default(""),
        headerMedia: z.json().default(""),
        buttonVariables: z.json().default(""),
      }),
      fields: [
        toField,
        {
          kind: "text",
          name: "template",
          label: "Template name",
          placeholder: "order_update",
          help: "An approved template. Use it to message someone who has not written to you in the last 24 hours.",
        },
        { kind: "text", name: "language", label: "Language code", placeholder: "en_US" },
        {
          kind: "textarea",
          name: "bodyVariables",
          label: "Body variables",
          rows: 3,
          placeholder: "Jane\n1042",
          help: 'Optional. One per line in order, or a JSON object such as {"name": "Jane"} for named variables.',
        },
        {
          kind: "select",
          name: "headerType",
          label: "Header variable",
          options: [
            { value: "none", label: "None" },
            { value: "text", label: "Text" },
            { value: "image", label: "Image" },
            { value: "video", label: "Video" },
            { value: "document", label: "Document" },
          ],
        },
        {
          kind: "text",
          name: "headerText",
          label: "Header text",
          help: 'The value of the header variable, or {"name": "value"} for a named one.',
          showWhen: { field: "headerType", equals: ["text"] },
        },
        {
          kind: "text",
          name: "headerMedia",
          label: "Header file",
          placeholder: "{{ nodes.drive_download_1.file }}",
          help: "A file from an earlier node, a public link or a media ID.",
          showWhen: { field: "headerType", equals: ["image", "video", "document"] },
        },
        {
          kind: "textarea",
          name: "buttonVariables",
          label: "Button variables",
          rows: 2,
          placeholder: "0 | url | 1042\n1 | quick_reply | cancel-1042",
          help: "Optional. One per line as position | url, quick_reply or copy_code | value. The first button is 0.",
        },
      ],
      validate: (config) =>
        requireTo(config) ??
        (isBlank(config.template) ? "Enter a template name." : null) ??
        (config.headerType === "text" && isBlank(config.headerText)
          ? "Enter the header text."
          : null) ??
        (["image", "video", "document"].includes(String(config.headerType)) &&
        isBlank(config.headerMedia)
          ? "Choose the header file."
          : null),
      run: async ({ config, installed, http, files, limits, signal, node, evaluate }) => {
        const name = requireText(config.template, "Enter a template name.");
        const code = languageOf(config.language);
        recipientOf(config.to);
        const body = textParametersOf(
          await variableSourceOf(node.config.bodyVariables, config.bodyVariables, evaluate),
          "Body variables",
        );
        const buttons = buttonVariablesOf(
          await buttonVariableSourceOf(
            node.config.buttonVariables,
            config.buttonVariables,
            evaluate,
          ),
        );
        const components: JsonRecord[] = [];
        if (config.headerType === "text") {
          const parameters = textParametersOf(
            await variableSourceOf(node.config.headerText, config.headerText, evaluate),
            "Header text",
          );
          if (parameters.length !== 1) throw new Error("A template header takes one variable.");
          components.push({ type: "header", parameters });
        } else if (config.headerType !== "none") {
          const media = await mediaSourceOf(config.headerMedia, config.headerType, {
            http,
            files,
            limits,
            installed,
            signal,
          });
          const filename: JsonRecord = {};
          if (config.headerType === "document" && media.name) filename.filename = media.name;
          const parameter: JsonRecord = { type: config.headerType };
          parameter[config.headerType] = { ...media.source, ...filename };
          components.push({ type: "header", parameters: [parameter] });
        }
        if (body.length > 0) components.push({ type: "body", parameters: body });
        components.push(...buttons);
        const output = await sendMessage({ http, installed, signal }, config.to, "template", {
          name,
          language: { code },
          ...(components.length > 0 ? { components } : {}),
        });
        return { output };
      },
    },
    send_media: {
      label: "Send Media",
      description: "Send an image, video, audio, document or sticker.",
      keyPrefix: "whatsapp_media",
      install: "account",
      docs: {
        result: `${messageDocs}. File takes a file from an earlier node, a public link or a media ID. Limits are 5 MB for images, 16 MB for video and audio, 100 MB for documents and 500 KB for stickers, within the server's request limit. ${windowHelp}`,
      },
      output: messageOutput,
      sample: whatsappSamples.message,
      config: z.object({
        ...recipientConfig,
        kind: z.enum(mediaKinds).default("image"),
        file: z.json().default(""),
        caption: z.json().default(""),
        filename: z.json().default(""),
        replyToMessageId: z.json().default(""),
      }),
      fields: [
        toField,
        {
          kind: "select",
          name: "kind",
          label: "Send as",
          options: [
            { value: "image", label: "Image" },
            { value: "video", label: "Video" },
            { value: "audio", label: "Audio" },
            { value: "document", label: "Document" },
            { value: "sticker", label: "Sticker" },
          ],
        },
        {
          kind: "text",
          name: "file",
          label: "File",
          placeholder: "{{ nodes.drive_download_1.file }}",
          help: `A file from an earlier node, a public link or a media ID. ${windowHelp}`,
        },
        {
          kind: "textarea",
          name: "caption",
          label: "Caption",
          rows: 2,
          help: `Optional. Up to ${maxCaptionLength} characters.`,
          showWhen: { field: "kind", equals: captionKinds },
        },
        {
          kind: "text",
          name: "filename",
          label: "File name",
          placeholder: "invoice.pdf",
          help: "Optional. The name the person sees.",
          showWhen: { field: "kind", equals: ["document"] },
        },
        replyField,
      ],
      validate: (config) =>
        requireTo(config) ?? (isBlank(config.file) ? "Choose or pass a file." : null),
      run: async ({ config, installed, http, files, limits, signal }) => {
        recipientOf(config.to);
        const caption = captionKinds.includes(config.kind) ? textOf(config.caption) : "";
        limitedText(caption, "caption", maxCaptionLength);
        const context = contextOf(config.replyToMessageId);
        const media = await mediaSourceOf(config.file, config.kind, {
          http,
          files,
          limits,
          installed,
          signal,
        });
        const filename =
          config.kind === "document" ? (optionalTextOf(config.filename) ?? media.name) : null;
        const output = await sendMessage(
          { http, installed, signal },
          config.to,
          config.kind,
          {
            ...media.source,
            ...(caption.trim() ? { caption } : {}),
            ...(filename ? { filename } : {}),
          },
          context,
        );
        return { output };
      },
    },
    send_buttons: {
      label: "Send Buttons",
      description: "Send reply buttons, a list to choose from or a link button.",
      keyPrefix: "whatsapp_buttons",
      install: "account",
      docs: {
        result: `${messageDocs}. Replies start WhatsApp Event with the button or row ID in buttonId. ${windowHelp}`,
      },
      output: messageOutput,
      sample: whatsappSamples.message,
      config: z.object({
        ...recipientConfig,
        type: z.enum(buttonTypes).default("reply"),
        body: z.json().default(""),
        header: z.json().default(""),
        footer: z.json().default(""),
        buttons: z.json().default(""),
        buttonText: z.json().default(""),
        rows: z.json().default(""),
        linkText: z.json().default(""),
        url: z.json().default(""),
        replyToMessageId: z.json().default(""),
      }),
      fields: [
        toField,
        {
          kind: "select",
          name: "type",
          label: "Type",
          options: [
            { value: "reply", label: "Reply buttons" },
            { value: "list", label: "List" },
            { value: "link", label: "Link button" },
          ],
        },
        { kind: "textarea", name: "body", label: "Message", rows: 3, help: windowHelp },
        { kind: "text", name: "header", label: "Header", help: "Optional. Up to 60 characters." },
        { kind: "text", name: "footer", label: "Footer", help: "Optional. Up to 60 characters." },
        {
          kind: "textarea",
          name: "buttons",
          label: "Buttons",
          rows: 3,
          placeholder: "Approve | approve\nReject | reject",
          help: `Up to ${maxButtons}, one per line as Title | ID. Titles up to ${maxButtonTitle} characters.`,
          showWhen: { field: "type", equals: ["reply"] },
        },
        {
          kind: "text",
          name: "buttonText",
          label: "List button",
          placeholder: "Choose a time",
          help: `Opens the list. Up to ${maxButtonTitle} characters.`,
          showWhen: { field: "type", equals: ["list"] },
        },
        {
          kind: "textarea",
          name: "rows",
          label: "Rows",
          rows: 5,
          placeholder: "Monday 10:00 | mon-10 | With Sam\nTuesday 14:00 | tue-14",
          help: `Up to ${maxRows}, one per line as Title | ID | description. A JSON list works too.`,
          showWhen: { field: "type", equals: ["list"] },
        },
        {
          kind: "text",
          name: "linkText",
          label: "Link button text",
          placeholder: "View order",
          showWhen: { field: "type", equals: ["link"] },
        },
        {
          kind: "text",
          name: "url",
          label: "Link",
          placeholder: "https://example.com/orders/1",
          showWhen: { field: "type", equals: ["link"] },
        },
        replyField,
      ],
      validate: (config) => requireTo(config) ?? (isBlank(config.body) ? "Enter a message." : null),
      run: async ({ config, installed, http, signal, node, evaluate }) => {
        const output = await sendMessage(
          { http, installed, signal },
          config.to,
          "interactive",
          interactiveOf({
            ...config,
            buttons: await choiceSourceOf(node.config.buttons, config.buttons, evaluate),
            rows: await choiceSourceOf(node.config.rows, config.rows, evaluate),
          }),
          contextOf(config.replyToMessageId),
        );
        return { output };
      },
    },
    send_location: {
      label: "Send Location",
      description: "Send a place on the map.",
      keyPrefix: "whatsapp_location",
      install: "account",
      docs: { result: `${messageDocs}. ${windowHelp}` },
      output: messageOutput,
      sample: whatsappSamples.message,
      config: z.object({
        ...recipientConfig,
        latitude: z.json().default(""),
        longitude: z.json().default(""),
        name: z.json().default(""),
        address: z.json().default(""),
      }),
      fields: [
        toField,
        { kind: "text", name: "latitude", label: "Latitude", placeholder: "37.4421" },
        { kind: "text", name: "longitude", label: "Longitude", placeholder: "-122.1615" },
        { kind: "text", name: "name", label: "Place name", help: "Optional." },
        { kind: "text", name: "address", label: "Address", help: "Optional." },
      ],
      validate: (config) =>
        requireTo(config) ??
        (isBlank(config.latitude) || isBlank(config.longitude)
          ? "Enter the latitude and longitude."
          : null),
      run: async ({ config, installed, http, signal }) => {
        const output = await sendMessage(
          { http, installed, signal },
          config.to,
          "location",
          locationOf(config),
        );
        return { output };
      },
    },
    react: {
      label: "React to Message",
      description: "Put an emoji on a message, or remove it.",
      keyPrefix: "whatsapp_react",
      install: "account",
      docs: {
        result:
          "{ messageId, emoji, reactionMessageId }. An empty emoji removes the reaction. Messages older than 30 days cannot be reacted to.",
      },
      output: reactionOutput,
      sample: whatsappSamples.reaction,
      config: z.object({
        ...recipientConfig,
        messageId: z.json().default(""),
        emoji: z.json().default(""),
      }),
      fields: [
        toField,
        messageIdField,
        {
          kind: "text",
          name: "emoji",
          label: "Emoji",
          placeholder: "👍",
          help: "Leave empty to remove your reaction.",
        },
      ],
      validate: (config) =>
        requireTo(config) ?? (isBlank(config.messageId) ? "Enter a message ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const messageId = messageIdOf(config.messageId);
        const emoji = textOf(config.emoji).trim();
        const sent = await sendMessage({ http, installed, signal }, config.to, "reaction", {
          message_id: messageId,
          emoji,
        });
        return { output: { messageId, emoji, reactionMessageId: sent.messageId } };
      },
    },
    mark_read: {
      label: "Mark as Read",
      description:
        "Show the sender that their message was read, and optionally that you are typing.",
      keyPrefix: "whatsapp_read",
      install: "account",
      docs: {
        result:
          "{ messageId, read, typing }. The typing indicator goes away with your reply, or after 25 seconds.",
      },
      output: readOutput,
      sample: whatsappSamples.read,
      config: z.object({ messageId: z.json().default(""), typing: z.enum(yesNo).default("no") }),
      fields: [
        messageIdField,
        { kind: "select", name: "typing", label: "Show typing", options: yesNoOptions },
      ],
      validate: (config) => (isBlank(config.messageId) ? "Enter a message ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const messageId = messageIdOf(config.messageId);
        const typing = config.typing === "yes";
        await postMessage(
          { http, installed, signal },
          {
            status: "read",
            message_id: messageId,
            ...(typing ? { typing_indicator: { type: "text" } } : {}),
          },
        );
        return { output: { messageId, read: true, typing } };
      },
    },
    download_media: {
      label: "Download Media",
      description: "Download a photo, voice note or document someone sent you.",
      keyPrefix: "whatsapp_download",
      install: "account",
      docs: {
        result:
          "{ mediaId, file }. file can be passed to other nodes. Media IDs from incoming messages work for 7 days.",
      },
      output: downloadOutput,
      sample: whatsappSamples.download,
      config: z.object({ mediaId: z.json().default(""), filename: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "mediaId",
          label: "Media",
          placeholder: "{{ trigger.file }}",
          help: "The media ID, or the whole file of a WhatsApp event.",
        },
        {
          kind: "text",
          name: "filename",
          label: "Filename",
          help: "Optional. The sender's file name is used when there is one.",
        },
      ],
      validate: (config) => (isBlank(config.mediaId) ? "Enter a media ID." : null),
      run: async ({ config, installed, http, signal }) => {
        if (isFileValue(config.mediaId)) {
          throw new Error("This is already a file. Pass a media ID, such as {{ trigger.file }}.");
        }
        const mediaId = mediaIdOf(config.mediaId);
        const source = recordOf(config.mediaId);
        const info = await callGraph({
          http,
          values: installed,
          signal,
          path: mediaId,
          request: { query: { phone_number_id: phoneNumberIdOf(installed) } },
        });
        const url = stringOf(info.url);
        if (!url?.startsWith("https://")) {
          throw new Error("WhatsApp did not say where to download the file from.");
        }
        const reported = stringOf(info.mime_type) ?? stringOf(source.mimeType);
        const extension = reported ? extensionOfMimeType(reported) : null;
        const name =
          optionalTextOf(config.filename) ??
          stringOf(source.name) ??
          (extension ? `${mediaId}.${extension}` : mediaId);
        const mimeType = reported ?? mimeTypeOfName(name);
        const token = tokenOf(installed);
        const response = await withoutSecrets(installed, signal, () =>
          http.downloadFile(
            {
              url,
              headers: { Authorization: `Bearer ${token}` },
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
        return { output: { mediaId, file: response.file } };
      },
    },
    list_templates: {
      label: "List Templates",
      description: "List the account's message templates.",
      keyPrefix: "whatsapp_templates",
      category: "data",
      install: "account",
      docs: {
        result:
          "{ templates: [{ id, name, language, status, category, components }], count, hasMore }.",
      },
      output: templatesOutput,
      sample: whatsappSamples.templates,
      config: z.object({
        status: z.enum(templateStatuses).default("all"),
        name: z.json().default(""),
        limit: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "all", label: "Any" },
            { value: "APPROVED", label: "Approved" },
            { value: "PENDING", label: "Pending" },
            { value: "REJECTED", label: "Rejected" },
          ],
        },
        {
          kind: "text",
          name: "name",
          label: "Name",
          help: "Optional. Only templates matching it.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Limit",
          placeholder: String(templatePageSize),
          help: `Up to ${maxTemplates}.`,
        },
      ],
      run: async ({ config, installed, http, signal }) => {
        const limit = templateLimitOf(config.limit);
        const name = optionalTextOf(config.name);
        const path = `${businessAccountIdOf(installed)}/message_templates`;
        const found: JsonValue[] = [];
        let after: string | null = null;
        const seen = new Set<string>();
        let pages = 0;
        do {
          const page: JsonRecord = await callGraph({
            http,
            values: installed,
            signal,
            path,
            request: {
              query: {
                fields: "id,name,language,status,category,components",
                limit: String(Math.min(templatePageSize, limit - found.length)),
                ...(config.status === "all" ? {} : { status: config.status }),
                ...(name ? { name } : {}),
                ...(after ? { after } : {}),
              },
            },
          });
          const records = recordsOf(page.data);
          found.push(...records);
          const paging = recordOf(page.paging);
          after = stringOf(paging.next) ? stringOf(recordOf(paging.cursors).after) : null;
          if (records.length === 0 || (after && seen.has(after))) after = null;
          if (after) seen.add(after);
          pages += 1;
        } while (after && found.length < limit && pages < maxTemplatePages);
        const templates = found.slice(0, limit).map(templateOf);
        return { output: { templates, count: templates.length, hasMore: after !== null } };
      },
    },
  },
});
