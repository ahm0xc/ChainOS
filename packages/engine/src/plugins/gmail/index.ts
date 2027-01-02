import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { GraphNode, JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import { googleHttpAuth } from "../google/api.ts";
import { accountOf, googleAuthorizeUrl, googleTokenUrl, isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { googleSetup } from "../google/setup.ts";
import { isEnclosedQuery } from "../search-query.ts";
import { callGmail } from "./api.ts";
import { emailOf, headerOf, replyHeaders, sentOf, summaryHeaders, summaryOf } from "./message.ts";
import {
  assertRecipientCount,
  buildRawMessage,
  decodeHeader,
  formatMailbox,
  mailboxesOfHeader,
  templatedMailboxesOf,
} from "./mime.ts";
import type { Mailbox, MessageFormat } from "./mime.ts";
import {
  attachmentOutput,
  draftOutput,
  emailOutput,
  emailSummaryOutput,
  labelsOutput,
  replyOutput,
  searchOutput,
  sentOutput,
} from "./outputs.ts";
import { gmailSamples } from "./samples.ts";
import { pollNewEmail } from "./triggers.ts";

type Call = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

const defaultScope = "https://www.googleapis.com/auth/gmail.modify";
const maxSearchResults = 50;
const metadataBatchSize = 5;

const intervals = ["1", "5", "15", "30", "60"] as const;
const systemLabels = [
  "INBOX",
  "SENT",
  "UNREAD",
  "STARRED",
  "IMPORTANT",
  "SPAM",
  "TRASH",
  "CATEGORY_PERSONAL",
  "CATEGORY_SOCIAL",
  "CATEGORY_PROMOTIONS",
  "CATEGORY_UPDATES",
  "CATEGORY_FORUMS",
];

const formats = ["text", "html"] as const;

const updateActions = [
  "mark_read",
  "mark_unread",
  "star",
  "unstar",
  "archive",
  "move_to_inbox",
  "add_labels",
  "remove_labels",
  "trash",
  "untrash",
] as const;

type UpdateAction = (typeof updateActions)[number];

const labelChanges: Partial<Record<UpdateAction, { add?: string[]; remove?: string[] }>> = {
  mark_read: { remove: ["UNREAD"] },
  mark_unread: { add: ["UNREAD"] },
  star: { add: ["STARRED"] },
  unstar: { remove: ["STARRED"] },
  archive: { remove: ["INBOX"] },
  move_to_inbox: { add: ["INBOX"] },
};

const composeConfig = {
  to: z.json().default(""),
  cc: z.json().default(""),
  bcc: z.json().default(""),
  subject: z.json().default(""),
  body: z.json().default(""),
  format: z.enum(formats).default("text"),
};

const bodyFields: FieldSpec[] = [
  {
    kind: "textarea",
    name: "body",
    label: "Message",
    rows: 8,
    placeholder: "Hi {{ trigger.body.name }}, thanks for your order.",
  },
  {
    kind: "select",
    name: "format",
    label: "Message format",
    options: [
      { value: "text", label: "Plain text" },
      { value: "html", label: "HTML" },
    ],
  },
];

const recipientFields: FieldSpec[] = [
  {
    kind: "text",
    name: "to",
    label: "To",
    placeholder: "ada@example.com, Grace Hopper <grace@example.com>",
    help: "One or more addresses, separated by commas.",
  },
  { kind: "text", name: "cc", label: "Cc", help: "Optional." },
  { kind: "text", name: "bcc", label: "Bcc", help: "Optional." },
  { kind: "text", name: "subject", label: "Subject" },
];

const messageIdField: FieldSpec = {
  kind: "text",
  name: "messageId",
  label: "Message ID",
  placeholder: "{{ trigger.body.id }}",
  help: "The Gmail ID of the email, as returned by Search Emails or Get Email.",
};

const emailDocs =
  "{ id, threadId, from, to, cc, subject, date, snippet, labelIds } of the email. Get Email also returns messageId, text, html, attachments and receivedAt.";

function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

function messageIdOf(value: JsonValue) {
  const id = textOf(value).trim();
  if (!id) throw new Error("Enter a message ID.");
  if (!/^[\w-]+$/.test(id)) throw new Error(`${id} is not a Gmail message ID.`);
  return id;
}

function limitOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) return 10;
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1 || count > maxSearchResults) {
    throw new Error(`Max results must be a whole number from 1 to ${maxSearchResults}.`);
  }
  return count;
}

function validateCompose(config: Record<string, JsonValue>) {
  if (isBlank(config.to) && isBlank(config.cc) && isBlank(config.bcc)) {
    return "Enter at least one recipient.";
  }
  return isBlank(config.subject) && isBlank(config.body) ? "Enter a subject or a message." : null;
}

async function composeOf(
  { node, evaluate }: { node: GraphNode; evaluate: Evaluate },
  config: {
    to: JsonValue;
    cc: JsonValue;
    bcc: JsonValue;
    subject: JsonValue;
    body: JsonValue;
    format: MessageFormat;
  },
  extra: { replyTo?: Mailbox[] } = {},
) {
  const to = await templatedMailboxesOf(config.to, node.config.to, evaluate, "To");
  const cc = await templatedMailboxesOf(config.cc, node.config.cc, evaluate, "Cc");
  const bcc = await templatedMailboxesOf(config.bcc, node.config.bcc, evaluate, "Bcc");
  return {
    recipientCount: to.length + cc.length + bcc.length,
    message: {
      to,
      cc,
      bcc,
      replyTo: extra.replyTo ?? [],
      subject: textOf(config.subject),
      body: textOf(config.body),
      format: config.format,
    },
  };
}

async function messageOf(call: Call, id: string, format: "full" | "metadata", headers: string[]) {
  return callGmail({
    ...call,
    scope: "gmail.readonly",
    request: {
      path: `/messages/${id}`,
      query: format === "metadata" ? { format, metadataHeaders: headers } : { format },
    },
  });
}

async function labelsOf(call: Call) {
  const body = await callGmail({
    ...call,
    scope: "gmail.labels",
    request: { path: "/labels" },
  });
  const list = isRecord(body) && Array.isArray(body.labels) ? body.labels : [];
  return list.flatMap((label) =>
    isRecord(label) && typeof label.id === "string" && typeof label.name === "string"
      ? [
          {
            id: label.id,
            name: label.name,
            type: typeof label.type === "string" ? label.type : "user",
          },
        ]
      : [],
  );
}

async function labelIdsOf(call: Call, value: JsonValue) {
  const wanted = namesIn(value);
  if (wanted.length === 0) throw new Error("Enter at least one label.");
  const labels = await labelsOf(call);
  const unknown: string[] = [];
  const ids = wanted.flatMap((item) => {
    const found =
      labels.find((label) => label.id === item) ??
      labels.find((label) => label.name.toLowerCase() === item.toLowerCase());
    if (!found) unknown.push(item);
    return found ? [found.id] : [];
  });
  if (unknown.length > 0) {
    throw new Error(
      `Gmail has no label called ${unknown.join(", ")}. Run List Labels to see the names.`,
    );
  }
  return ids;
}

async function ownAddressOf(call: Call) {
  const stored = call.installed?.account?.trim().toLowerCase();
  if (stored) return stored;
  const body = await callGmail({ ...call, scope: "gmail.readonly", request: { path: "/profile" } });
  return isRecord(body) && typeof body.emailAddress === "string"
    ? body.emailAddress.toLowerCase()
    : "";
}

function namesIn(value: JsonValue) {
  return (Array.isArray(value) ? value.map(textOf) : textOf(value).split(/[,\n]/))
    .map((item) => item.trim())
    .filter(Boolean);
}

async function watchedLabelIdsOf(call: Call, value: JsonValue) {
  const wanted = namesIn(value);
  if (wanted.length === 0) return [];
  const system = wanted.map((item) => item.toUpperCase());
  return system.every((item) => systemLabels.includes(item)) ? system : labelIdsOf(call, wanted);
}

function newEmailQueryOf(config: {
  labels: JsonValue;
  from: JsonValue;
  query: JsonValue;
  status: "any" | "unread";
}) {
  const search = textOf(config.query).trim();
  if (!isEnclosedQuery(search)) {
    throw new Error("The search has a quote or parenthesis without its pair.");
  }
  const senders = namesIn(config.from);
  const invalid = senders.find((sender) => /[\s(){}"]/.test(sender));
  if (invalid) throw new Error(`${invalid} is not an email address or a domain.`);
  return [
    ...(search ? [`(${search})`] : []),
    ...(senders.length > 0 ? [`from:(${senders.join(" OR ")})`] : []),
    ...(config.status === "unread" ? ["is:unread"] : []),
    ...(isBlank(config.labels) ? ["-in:draft"] : []),
  ].join(" ");
}

function withoutRepeats(mailboxes: Mailbox[], excluded: Set<string>) {
  const kept: Mailbox[] = [];
  for (const mailbox of mailboxes) {
    const key = mailbox.email.toLowerCase();
    if (excluded.has(key)) continue;
    excluded.add(key);
    kept.push(mailbox);
  }
  return kept;
}

function replySubjectOf(subject: string) {
  const line = subject.replace(/[\r\n]+/g, " ").trim();
  return /^re:/i.test(line) ? line : `Re: ${line}`;
}

export const gmailPlugin = definePlugin({
  id: "gmail",
  name: "Gmail",
  description: "Send, read, search and organize email in a Gmail account.",
  icon: "EnvelopeSimple",
  hosts: ["gmail.googleapis.com", "oauth2.googleapis.com", "openidconnect.googleapis.com"],
  installs: {
    account: {
      httpAuth: googleHttpAuth,
      label: "Gmail account",
      description: "Send, read, search and organize email in one Gmail account.",
      setupGuide: "/plugins/gmail/#set-up",
      setup: googleSetup({ name: "Gmail API", id: "gmail.googleapis.com" }),
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "1234567890-abc.apps.googleusercontent.com",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        apiName: "Gmail API",
        managedClient: "google",
        authorizeUrl: googleAuthorizeUrl,
        tokenUrl: googleTokenUrl,
        defaultScopes: [defaultScope],
        requiredScopes: ["openid", "email"],
        authorizeParams: { access_type: "offline", prompt: "consent" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    new_email: {
      kind: "poll",
      label: "New Email",
      description: "Start the workflow when an email arrives in the Gmail account.",
      keyPrefix: "gmail_new_email",
      install: "account",
      docs: {
        result:
          "{ id, threadId, from, to, cc, subject, date, snippet, labelIds, messageId, text, html, attachments, receivedAt } of the new email. With Content set to Headers only it has no messageId, text, html or attachments. Gmail is checked on a timer while the workflow is published and on, and emails that arrive while it is off are skipped.",
      },
      output: (config) => (config.content === "headers" ? emailSummaryOutput : emailOutput),
      sample: (config) =>
        config.content === "headers" ? gmailSamples.summary : gmailSamples.email,
      config: z.object({
        labels: z.json().default("INBOX"),
        from: z.json().default(""),
        query: z.json().default(""),
        status: z.enum(["any", "unread"]).default("any"),
        content: z.enum(["full", "headers"]).default("full"),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        {
          kind: "text",
          name: "labels",
          label: "Labels",
          placeholder: "INBOX",
          help: "Label names or IDs, separated by commas. An email must have all of them. Leave empty for all mail, which includes the emails you send.",
        },
        {
          kind: "text",
          name: "from",
          label: "From",
          placeholder: "billing@example.com, example.org",
          help: "Optional. Only start for emails from these addresses or domains, separated by commas.",
        },
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "has:attachment subject:invoice",
          help: "Optional. Any search you can type in Gmail. Only emails it finds start the workflow.",
        },
        {
          kind: "select",
          name: "status",
          label: "Emails",
          options: [
            { value: "any", label: "All new emails" },
            { value: "unread", label: "Only unread emails" },
          ],
        },
        {
          kind: "select",
          name: "content",
          label: "Content",
          help: "Headers only is faster and skips the text, HTML and attachment list.",
          options: [
            { value: "full", label: "Full email" },
            { value: "headers", label: "Headers only" },
          ],
        },
        {
          kind: "select",
          name: "interval",
          label: "Check every",
          options: intervals.map((value) => ({
            value,
            label: value === "1" ? "1 minute" : `${value} minutes`,
          })),
        },
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, installed, http, signal, state, limit }) => {
        const call = { http, installed, signal };
        return pollNewEmail(call, {
          query: newEmailQueryOf(config),
          labelIds: await watchedLabelIdsOf(call, config.labels),
          content: config.content,
          state,
          limit,
        });
      },
    },
  },
  actions: {
    send_email: {
      label: "Send Email",
      description: "Send an email from your Gmail account.",
      keyPrefix: "gmail_send",
      install: "account",
      docs: { result: "{ id, threadId, labelIds } of the sent email." },
      output: sentOutput,
      sample: gmailSamples.sent,
      config: z.object({ ...composeConfig, replyTo: z.json().default("") }),
      fields: [
        ...recipientFields,
        ...bodyFields,
        {
          kind: "text",
          name: "replyTo",
          label: "Reply-To",
          help: "Optional. Where replies should go.",
        },
      ],
      validate: validateCompose,
      run: async ({ config, installed, http, signal, node, evaluate }) => {
        const { recipientCount, message } = await composeOf({ node, evaluate }, config, {
          replyTo: await templatedMailboxesOf(
            config.replyTo,
            node.config.replyTo,
            evaluate,
            "Reply-To",
          ),
        });
        if (recipientCount === 0) throw new Error("Enter at least one recipient.");
        const sent = await callGmail({
          http,
          installed,
          signal,
          scope: "gmail.send",
          request: {
            method: "POST",
            path: "/messages/send",
            json: { raw: buildRawMessage(message) },
          },
        });
        return { output: sentOf(sent) };
      },
    },
    reply_to_email: {
      label: "Reply to Email",
      description: "Reply to an email in its conversation.",
      keyPrefix: "gmail_reply",
      install: "account",
      docs: { result: "{ id, threadId, labelIds } of the reply." },
      output: replyOutput,
      sample: gmailSamples.reply,
      config: z.object({
        messageId: z.json().default(""),
        body: z.json().default(""),
        format: z.enum(formats).default("text"),
        recipients: z.enum(["sender", "all"]).default("sender"),
      }),
      fields: [
        messageIdField,
        ...bodyFields,
        {
          kind: "select",
          name: "recipients",
          label: "Reply to",
          options: [
            { value: "sender", label: "The sender" },
            { value: "all", label: "Everyone on the email" },
          ],
        },
      ],
      validate: (config) =>
        isBlank(config.messageId)
          ? "Enter a message ID."
          : isBlank(config.body)
            ? "Enter a message."
            : null,
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const id = messageIdOf(config.messageId);
        const original = await callGmail({
          ...call,
          scope: "gmail.modify",
          request: {
            path: `/messages/${id}`,
            query: { format: "metadata", metadataHeaders: replyHeaders },
          },
        });
        const header = (name: string) => headerOf(original, name);
        const own = new Set<string>([await ownAddressOf(call)]);
        const sender = mailboxesOfHeader(header("Reply-To")?.trim() || header("From"));
        const to = withoutRepeats(sender, new Set());
        const everyone =
          config.recipients === "all"
            ? [...mailboxesOfHeader(header("To")), ...mailboxesOfHeader(header("Cc"))]
            : [];
        const cc = withoutRepeats(
          everyone,
          new Set([...own, ...to.map((item) => item.email.toLowerCase())]),
        );
        if (to.length === 0) throw new Error("The email has no sender to reply to.");
        assertRecipientCount(to.length, "The reply's To");
        assertRecipientCount(cc.length, "The reply's Cc");
        const messageId = header("Message-Id");
        const references = [header("References"), messageId].filter(Boolean).join(" ");
        const raw = buildRawMessage({
          to,
          cc,
          bcc: [],
          replyTo: [],
          subject: replySubjectOf(decodeHeader(header("Subject") ?? "")),
          body: textOf(config.body),
          format: config.format,
          ...(messageId ? { inReplyTo: messageId } : {}),
          ...(references ? { references } : {}),
        });
        const threadId =
          isRecord(original) && typeof original.threadId === "string"
            ? original.threadId
            : undefined;
        const sent = await callGmail({
          ...call,
          scope: "gmail.modify",
          request: {
            method: "POST",
            path: "/messages/send",
            json: { raw, ...(threadId ? { threadId } : {}) },
          },
        });
        return {
          output: { ...sentOf(sent), to: to.map(formatMailbox), cc: cc.map(formatMailbox) },
        };
      },
    },
    create_draft: {
      label: "Create Draft",
      description: "Save an email as a draft without sending it.",
      keyPrefix: "gmail_draft",
      install: "account",
      docs: { result: "{ id, messageId, threadId } of the draft." },
      output: draftOutput,
      sample: gmailSamples.draft,
      config: z.object(composeConfig),
      fields: [...recipientFields, ...bodyFields],
      validate: (config) =>
        isBlank(config.subject) && isBlank(config.body) ? "Enter a subject or a message." : null,
      run: async ({ config, installed, http, signal, node, evaluate }) => {
        const { message } = await composeOf({ node, evaluate }, config);
        const draft = await callGmail({
          http,
          installed,
          signal,
          scope: "gmail.compose",
          request: {
            method: "POST",
            path: "/drafts",
            json: { message: { raw: buildRawMessage(message) } },
          },
        });
        const record = isRecord(draft) ? draft : {};
        const inner = isRecord(record.message) ? record.message : {};
        return {
          output: {
            id: typeof record.id === "string" ? record.id : null,
            messageId: typeof inner.id === "string" ? inner.id : null,
            threadId: typeof inner.threadId === "string" ? inner.threadId : null,
          },
        };
      },
    },
    get_email: {
      label: "Get Email",
      description: "Read one email, with its text, HTML and attachment list.",
      keyPrefix: "gmail_get",
      install: "account",
      docs: { result: emailDocs },
      output: emailOutput,
      sample: gmailSamples.email,
      config: z.object({ messageId: z.json().default("") }),
      fields: [messageIdField],
      validate: (config) => (isBlank(config.messageId) ? "Enter a message ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const message = await messageOf(
          { http, installed, signal },
          messageIdOf(config.messageId),
          "full",
          [],
        );
        return { output: emailOf(message) };
      },
    },
    download_attachment: {
      label: "Download Attachment",
      description: "Download a file attached to an email.",
      keyPrefix: "gmail_attachment",
      install: "account",
      docs: {
        result:
          "{ filename, mimeType, size, file }. file can be passed to any node that takes a file. Take the attachment ID, file name and content type from the attachments of Get Email or of the New Email trigger.",
      },
      output: attachmentOutput,
      sample: gmailSamples.attachment,
      config: z.object({
        messageId: z.json().default(""),
        attachmentId: z.json().default(""),
        filename: z.json().default(""),
        mimeType: z.json().default(""),
      }),
      fields: [
        messageIdField,
        {
          kind: "text",
          name: "attachmentId",
          label: "Attachment ID",
          placeholder: "{{ trigger.attachments[0].attachmentId }}",
          help: "The attachmentId of one entry in the email's attachments.",
        },
        {
          kind: "text",
          name: "filename",
          label: "File name",
          placeholder: "{{ trigger.attachments[0].filename }}",
          help: "Optional. The name to give the downloaded file.",
        },
        {
          kind: "text",
          name: "mimeType",
          label: "Content type",
          placeholder: "{{ trigger.attachments[0].mimeType }}",
          help: "Optional. Gmail does not send it with the file, so pass the one from the attachment list.",
        },
      ],
      validate: (config) =>
        isBlank(config.messageId)
          ? "Enter a message ID."
          : isBlank(config.attachmentId)
            ? "Enter an attachment ID."
            : null,
      run: async ({ config, installed, http, signal, files }) => {
        const attachmentId = textOf(config.attachmentId).trim();
        if (!/^[\w-]+$/.test(attachmentId)) {
          throw new Error("That is not a Gmail attachment ID.");
        }
        const attachment = await callGmail({
          http,
          installed,
          signal,
          scope: "gmail.readonly",
          request: {
            path: `/messages/${messageIdOf(config.messageId)}/attachments/${attachmentId}`,
          },
        });
        const data = isRecord(attachment) ? attachment.data : null;
        if (typeof data !== "string") throw new Error("Gmail did not send the attachment.");
        const file = await files.create({
          name: textOf(config.filename).trim() || "attachment",
          mimeType: textOf(config.mimeType).trim() || "application/octet-stream",
          bytes: new Uint8Array(Buffer.from(data, "base64url")),
        });
        return {
          output: { filename: file.name, mimeType: file.mimeType, size: file.size, file },
        };
      },
    },
    search_emails: {
      label: "Search Emails",
      description: "Find emails with a Gmail search query.",
      keyPrefix: "gmail_search",
      install: "account",
      docs: {
        result:
          "{ emails, count, hasMore }. Each email is { id, threadId, from, to, cc, subject, date, snippet, labelIds }. Use Get Email for the full text.",
      },
      output: searchOutput,
      sample: gmailSamples.search,
      config: z.object({ query: z.json().default(""), maxResults: z.json().default("10") }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "is:unread from:billing@example.com newer_than:1d",
          help: "Any search you can type in Gmail. Leave empty for the latest emails.",
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
      ],
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const limit = limitOf(config.maxResults);
        const query = textOf(config.query).trim();
        const listed = await callGmail({
          ...call,
          scope: "gmail.readonly",
          request: {
            path: "/messages",
            query: { maxResults: String(limit), ...(query ? { q: query } : {}) },
          },
        });
        const record = isRecord(listed) ? listed : {};
        const ids = (Array.isArray(record.messages) ? record.messages : []).flatMap((item) =>
          isRecord(item) && typeof item.id === "string" ? [item.id] : [],
        );
        const emails: JsonRecord[] = [];
        for (let start = 0; start < ids.length; start += metadataBatchSize) {
          const batch = await Promise.all(
            ids
              .slice(start, start + metadataBatchSize)
              .map((id) => messageOf(call, id, "metadata", summaryHeaders)),
          );
          emails.push(...batch.map(summaryOf));
        }
        return {
          output: {
            emails,
            count: emails.length,
            hasMore: typeof record.nextPageToken === "string",
          },
        };
      },
    },
    update_email: {
      label: "Update Email",
      description: "Mark, star, archive, label or trash an email.",
      keyPrefix: "gmail_update",
      install: "account",
      docs: {
        result:
          "{ id, threadId, labelIds } of the email after the change. Trash only moves the email to Trash, where Gmail deletes it after 30 days.",
      },
      output: sentOutput,
      sample: gmailSamples.updated,
      config: z.object({
        messageId: z.json().default(""),
        action: z.enum(updateActions).default("mark_read"),
        labels: z.json().default(""),
      }),
      fields: [
        messageIdField,
        {
          kind: "select",
          name: "action",
          label: "Action",
          options: [
            { value: "mark_read", label: "Mark as read" },
            { value: "mark_unread", label: "Mark as unread" },
            { value: "star", label: "Star" },
            { value: "unstar", label: "Remove star" },
            { value: "archive", label: "Archive" },
            { value: "move_to_inbox", label: "Move to Inbox" },
            { value: "add_labels", label: "Add labels" },
            { value: "remove_labels", label: "Remove labels" },
            { value: "trash", label: "Move to Trash" },
            { value: "untrash", label: "Restore from Trash" },
          ],
        },
        {
          kind: "text",
          name: "labels",
          label: "Labels",
          placeholder: "Receipts, Clients/Acme",
          help: "Label names or IDs, separated by commas.",
          showWhen: { field: "action", equals: ["add_labels", "remove_labels"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.messageId)) return "Enter a message ID.";
        const needsLabels = config.action === "add_labels" || config.action === "remove_labels";
        return needsLabels && isBlank(config.labels) ? "Enter at least one label." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const id = messageIdOf(config.messageId);
        if (config.action === "trash" || config.action === "untrash") {
          const moved = await callGmail({
            ...call,
            scope: "gmail.modify",
            request: { method: "POST", path: `/messages/${id}/${config.action}` },
          });
          return { output: sentOf(moved) };
        }
        const fixed = labelChanges[config.action];
        const chosen =
          config.action === "add_labels" || config.action === "remove_labels"
            ? await labelIdsOf(call, config.labels)
            : [];
        const add = config.action === "add_labels" ? chosen : (fixed?.add ?? []);
        const remove = config.action === "remove_labels" ? chosen : (fixed?.remove ?? []);
        const changed = await callGmail({
          ...call,
          scope: "gmail.modify",
          request: {
            method: "POST",
            path: `/messages/${id}/modify`,
            json: { addLabelIds: add, removeLabelIds: remove },
          },
        });
        return { output: sentOf(changed) };
      },
    },
    list_labels: {
      label: "List Labels",
      description: "List the labels in the Gmail account.",
      keyPrefix: "gmail_labels",
      install: "account",
      docs: {
        result:
          "{ labels, count }. Each label is { id, name, type }, where type is system or user.",
      },
      output: labelsOutput,
      sample: gmailSamples.labels,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http, signal }) => {
        const labels = await labelsOf({ http, installed, signal });
        return { output: { labels, count: labels.length } };
      },
    },
  },
});
