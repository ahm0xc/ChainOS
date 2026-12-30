import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import { mailboxesOf } from "../gmail/mime.ts";
import type { Mailbox } from "../gmail/mime.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { microsoftHttpAuth } from "./api.ts";
import { accountOf, callOutlook, microsoftAuthorizeUrl, microsoftTokenUrl } from "./api.ts";
import type { SaveInstalled } from "./api.ts";
import {
  attachmentExpand,
  emailOf,
  emailSelect,
  labelOf,
  recipientsOf,
  summaryOf,
  summarySelect,
} from "./message.ts";
import {
  draftOutput,
  emailOutput,
  emailSummaryOutput,
  foldersOutput,
  replyOutput,
  searchOutput,
  sentOutput,
} from "./outputs.ts";
import { outlookSamples } from "./samples.ts";
import { microsoftSetup } from "./setup.ts";
import { pollNewEmail } from "./triggers.ts";

type Call = {
  http: PluginHttp;
  installed: InstallValues | null;
  saveInstalled?: SaveInstalled;
  signal?: AbortSignal;
};

type Folder = {
  id: string;
  name: string;
  path: string;
  unreadCount: number;
  totalCount: number;
};

const maxSearchResults = 50;
const maxFolderDepth = 3;
const maxFolderRequests = 30;
const graphOrigin = "https://graph.microsoft.com/";
const folderSelect = "id,displayName,childFolderCount,unreadItemCount,totalItemCount";

const formats = ["text", "html"] as const;
const intervals = ["1", "5", "15", "30", "60"] as const;

type Format = (typeof formats)[number];

const updateActions = [
  "mark_read",
  "mark_unread",
  "flag",
  "unflag",
  "archive",
  "move_to_inbox",
  "move_to_folder",
  "set_categories",
  "delete",
] as const;

type UpdateAction = (typeof updateActions)[number];

const flagChanges: Partial<Record<UpdateAction, JsonRecord>> = {
  mark_read: { isRead: true },
  mark_unread: { isRead: false },
  flag: { flag: { flagStatus: "flagged" } },
  unflag: { flag: { flagStatus: "notFlagged" } },
};

const wellKnownMoves: Partial<Record<UpdateAction, string>> = {
  archive: "archive",
  move_to_inbox: "inbox",
  delete: "deleteditems",
};

const wellKnownFolders: Record<string, string> = {
  inbox: "inbox",
  drafts: "drafts",
  sent: "sentitems",
  "sent items": "sentitems",
  sentitems: "sentitems",
  deleted: "deleteditems",
  "deleted items": "deleteditems",
  deleteditems: "deleteditems",
  trash: "deleteditems",
  junk: "junkemail",
  "junk email": "junkemail",
  junkemail: "junkemail",
  spam: "junkemail",
  archive: "archive",
  outbox: "outbox",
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
  help: "The Outlook ID of the email, as returned by Search Emails or Get Email.",
};

const folderField: FieldSpec = {
  kind: "text",
  name: "folder",
  label: "Folder",
  placeholder: "Inbox, Archive or Inbox/Clients",
  help: "A folder name, a path such as Inbox/Clients, or an ID. Run List Folders to see them.",
};

const emailDocs =
  "{ id, conversationId, subject, from, to, cc, receivedAt, isRead, hasAttachments, flagged, categories, preview, webLink } of the email. Get Email also returns bcc, replyTo, messageId, sentAt, body, bodyFormat and attachments.";

function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

function messageIdOf(value: JsonValue) {
  const id = textOf(value).trim();
  if (!id) throw new Error("Enter a message ID.");
  if (!/^[\w\-=+/.]+$/.test(id)) throw new Error(`${id} is not an Outlook message ID.`);
  return encodeURIComponent(id);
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

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function htmlOf(text: string) {
  return escapeHtml(text).replace(/\r?\n/g, "<br>");
}

function validateCompose(config: Record<string, JsonValue>) {
  if (isBlank(config.to) && isBlank(config.cc) && isBlank(config.bcc)) {
    return "Enter at least one recipient.";
  }
  return isBlank(config.subject) && isBlank(config.body) ? "Enter a subject or a message." : null;
}

function composeOf(
  config: {
    to: JsonValue;
    cc: JsonValue;
    bcc: JsonValue;
    subject: JsonValue;
    body: JsonValue;
    format: Format;
  },
  replyTo: Mailbox[] = [],
) {
  const to = mailboxesOf(config.to, "To");
  const cc = mailboxesOf(config.cc, "Cc");
  const bcc = mailboxesOf(config.bcc, "Bcc");
  return {
    to,
    cc,
    recipientCount: to.length + cc.length + bcc.length,
    message: {
      subject: textOf(config.subject),
      body: {
        contentType: config.format === "html" ? "HTML" : "Text",
        content: textOf(config.body),
      },
      toRecipients: recipientsOf(to),
      ccRecipients: recipientsOf(cc),
      bccRecipients: recipientsOf(bcc),
      replyTo: recipientsOf(replyTo),
    },
  };
}

function replyBodyOf(
  existing: { contentType: string; content: string },
  text: string,
  format: Format,
) {
  const existingIsHtml = existing.contentType.toLowerCase() === "html";
  if (!existingIsHtml && format === "text") {
    return { contentType: "Text", content: `${text}\r\n\r\n${existing.content}` };
  }
  const mine = format === "html" ? text : htmlOf(text);
  if (!existingIsHtml) {
    return {
      contentType: "HTML",
      content: `<div>${mine}</div><br><pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(existing.content)}</pre>`,
    };
  }
  const opening = /<body[^<>]*>/i.exec(existing.content);
  const at = opening ? opening.index + opening[0].length : 0;
  return {
    contentType: "HTML",
    content: `${existing.content.slice(0, at)}<div>${mine}</div><br>${existing.content.slice(at)}`,
  };
}

function listOf(body: JsonValue) {
  return isRecord(body) && Array.isArray(body.value) ? body.value : [];
}

function nextPageOf(body: JsonValue) {
  const link = isRecord(body) ? body["@odata.nextLink"] : null;
  return typeof link === "string" && link.startsWith(graphOrigin) ? link : null;
}

async function foldersOf(call: Call) {
  const found: Folder[] = [];
  const queue: { id: string | null; path: string; depth: number; page?: string }[] = [
    { id: null, path: "", depth: 0 },
  ];
  let requests = 0;
  let isComplete = true;
  for (let next = queue.shift(); next; next = queue.shift()) {
    if (requests >= maxFolderRequests) {
      isComplete = false;
      break;
    }
    requests++;
    const listed = await callOutlook({
      ...call,
      scope: "Mail.Read",
      request: next.page
        ? { url: next.page }
        : {
            path:
              next.id === null
                ? "/mailFolders"
                : `/mailFolders/${encodeURIComponent(next.id)}/childFolders`,
            query: { $top: "100", $select: folderSelect },
          },
    });
    const page = nextPageOf(listed);
    if (page) queue.unshift({ ...next, page });
    for (const item of listOf(listed)) {
      if (!isRecord(item) || typeof item.id !== "string") continue;
      const name = typeof item.displayName === "string" ? item.displayName : "";
      const path = next.path ? `${next.path}/${name}` : name;
      found.push({
        id: item.id,
        name,
        path,
        unreadCount: typeof item.unreadItemCount === "number" ? item.unreadItemCount : 0,
        totalCount: typeof item.totalItemCount === "number" ? item.totalItemCount : 0,
      });
      if (typeof item.childFolderCount === "number" && item.childFolderCount > 0) {
        if (next.depth + 1 < maxFolderDepth) {
          queue.push({ id: item.id, path, depth: next.depth + 1 });
        }
      }
    }
  }
  return { folders: found, isComplete };
}

async function folderIdOf(call: Call, value: JsonValue) {
  const wanted = textOf(value).trim();
  if (!wanted) throw new Error("Enter a folder.");
  const alias = wanted.toLowerCase();
  const known = Object.hasOwn(wellKnownFolders, alias) ? wellKnownFolders[alias] : null;
  if (known) return known;
  const { folders, isComplete } = await foldersOf(call);
  const lower = wanted.toLowerCase();
  const byId = folders.find((folder) => folder.id === wanted);
  if (byId) return byId.id;
  const byPath = folders.filter((folder) => folder.path.toLowerCase() === lower);
  const matches =
    byPath.length > 0 ? byPath : folders.filter((folder) => folder.name.toLowerCase() === lower);
  if (matches.length > 1) {
    throw new Error(
      `More than one folder is called ${wanted}. Use a path such as ${matches[0]?.path}, or an ID.`,
    );
  }
  if (matches[0]) return matches[0].id;
  if (/^[\w=-]{40,}$/.test(wanted)) return wanted;
  if (!isComplete) {
    throw new Error(
      `This mailbox has too many folders to look ${wanted} up by name. Use the folder's ID instead.`,
    );
  }
  throw new Error(`Outlook has no folder called ${wanted}. Run List Folders to see the names.`);
}

function categoriesOf(value: JsonValue) {
  return (Array.isArray(value) ? value.map(textOf) : textOf(value).split(/[,\n]/))
    .map((item) => item.trim())
    .filter(Boolean);
}

export const outlookPlugin = definePlugin({
  id: "outlook",
  name: "Outlook",
  description: "Send, read, search and organize email in an Outlook or Microsoft 365 mailbox.",
  icon: "EnvelopeSimple",
  hosts: ["graph.microsoft.com", "login.microsoftonline.com"],
  installs: {
    account: {
      httpAuth: microsoftHttpAuth,
      label: "Outlook account",
      description: "Send, read, search and organize email in one Microsoft account.",
      setupGuide: "/plugins/outlook/#set-up",
      setup: microsoftSetup,
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "00000000-0000-0000-0000-000000000000",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        provider: "Microsoft",
        apiName: "Microsoft Graph API",
        missingRefreshTokenHelp:
          "Microsoft did not return a refresh token. Remove the app at myapps.microsoft.com, then connect again.",
        storesRequestedScopes: true,
        authorizeUrl: microsoftAuthorizeUrl,
        tokenUrl: microsoftTokenUrl,
        defaultScopes: ["Mail.ReadWrite", "Mail.Send"],
        requiredScopes: ["offline_access", "User.Read"],
        authorizeParams: { prompt: "select_account" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    new_email: {
      kind: "poll",
      label: "New Email",
      description: "Start the workflow when an email arrives in an Outlook folder.",
      keyPrefix: "outlook_new_email",
      install: "account",
      docs: {
        result:
          "{ id, conversationId, subject, from, to, cc, receivedAt, isRead, hasAttachments, flagged, categories, preview, webLink, bcc, replyTo, messageId, sentAt, body, bodyFormat, attachments } of the new email. With Content set to Headers only it stops at webLink. Outlook is checked on a timer while the workflow is published and on, and emails that arrive while it is off are skipped.",
      },
      output: (config) => (config.content === "headers" ? emailSummaryOutput : emailOutput),
      sample: (config) =>
        config.content === "headers" ? outlookSamples.summary : outlookSamples.email,
      config: z.object({
        folder: z.json().default("Inbox"),
        from: z.json().default(""),
        subject: z.json().default(""),
        status: z.enum(["any", "unread"]).default("any"),
        content: z.enum(["full", "headers"]).default("full"),
        format: z.enum(formats).default("text"),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        folderField,
        {
          kind: "text",
          name: "from",
          label: "From contains",
          placeholder: "billing@example.com",
          help: "Optional. Only start for emails whose sender contains this text.",
        },
        {
          kind: "text",
          name: "subject",
          label: "Subject contains",
          placeholder: "Invoice",
          help: "Optional. Only start for emails whose subject contains this text.",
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
          help: "Headers only is faster and skips the body and attachment list.",
          options: [
            { value: "full", label: "Full email" },
            { value: "headers", label: "Headers only" },
          ],
        },
        {
          kind: "select",
          name: "format",
          label: "Body format",
          options: [
            { value: "text", label: "Plain text" },
            { value: "html", label: "HTML" },
          ],
          showWhen: { field: "content", equals: ["full"] },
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
      validate: (config) => (isBlank(config.folder) ? "Enter a folder." : null),
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, installed, saveInstalled, http, signal, state, limit }) => {
        const call = { http, installed, saveInstalled, signal };
        return pollNewEmail(call, {
          folderId: await folderIdOf(call, config.folder),
          from: textOf(config.from).trim(),
          subject: textOf(config.subject).trim(),
          status: config.status,
          content: config.content,
          format: config.format,
          state,
          limit,
        });
      },
    },
  },
  actions: {
    send_email: {
      label: "Send Email",
      description: "Send an email from your Outlook account.",
      keyPrefix: "outlook_send",
      install: "account",
      docs: {
        result:
          "{ sent, subject, to, cc }. Outlook does not return an ID for sent email. The email is saved in Sent Items.",
      },
      output: sentOutput,
      sample: outlookSamples.sent,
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
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const { to, cc, recipientCount, message } = composeOf(
          config,
          mailboxesOf(config.replyTo, "Reply-To"),
        );
        if (recipientCount === 0) throw new Error("Enter at least one recipient.");
        await callOutlook({
          http,
          installed,
          saveInstalled,
          signal,
          scope: "Mail.Send",
          request: {
            method: "POST",
            path: "/sendMail",
            json: { message, saveToSentItems: true },
          },
        });
        return {
          output: {
            sent: true,
            subject: message.subject,
            to: to.map(labelOf),
            cc: cc.map(labelOf),
          },
        };
      },
    },
    reply_to_email: {
      label: "Reply to Email",
      description: "Reply to an email in its conversation.",
      keyPrefix: "outlook_reply",
      install: "account",
      docs: {
        result:
          "{ sent, messageId, conversationId, subject, to, cc } of the reply. messageId is the email that was answered.",
      },
      output: replyOutput,
      sample: outlookSamples.reply,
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
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const call = { http, installed, saveInstalled, signal };
        const id = messageIdOf(config.messageId);
        const created = await callOutlook({
          ...call,
          scope: "Mail.ReadWrite",
          request: {
            method: "POST",
            path: `/messages/${id}/${config.recipients === "all" ? "createReplyAll" : "createReply"}`,
            json: {},
          },
        });
        const draft = isRecord(created) ? created : {};
        if (typeof draft.id !== "string") throw new Error("Outlook did not create the reply.");
        const draftPath = `/messages/${encodeURIComponent(draft.id)}`;
        const existing = isRecord(draft.body) ? draft.body : {};
        const body = replyBodyOf(
          {
            contentType: typeof existing.contentType === "string" ? existing.contentType : "html",
            content: typeof existing.content === "string" ? existing.content : "",
          },
          textOf(config.body),
          config.format,
        );
        try {
          await callOutlook({
            ...call,
            scope: "Mail.ReadWrite",
            request: { method: "PATCH", path: draftPath, json: { body } },
          });
          await callOutlook({
            ...call,
            scope: "Mail.Send",
            request: { method: "POST", path: `${draftPath}/send` },
          });
        } catch (error) {
          await callOutlook({
            ...call,
            scope: "Mail.ReadWrite",
            request: { method: "DELETE", path: draftPath },
          }).catch(() => undefined);
          throw error;
        }
        const summary = summaryOf(draft);
        return {
          output: {
            sent: true,
            messageId: textOf(config.messageId).trim(),
            conversationId: summary.conversationId ?? null,
            subject: summary.subject ?? null,
            to: summary.to ?? [],
            cc: summary.cc ?? [],
          },
        };
      },
    },
    create_draft: {
      label: "Create Draft",
      description: "Save an email as a draft without sending it.",
      keyPrefix: "outlook_draft",
      install: "account",
      docs: { result: "{ id, conversationId, webLink } of the draft." },
      output: draftOutput,
      sample: outlookSamples.draft,
      config: z.object(composeConfig),
      fields: [...recipientFields, ...bodyFields],
      validate: (config) =>
        isBlank(config.subject) && isBlank(config.body) ? "Enter a subject or a message." : null,
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const { message } = composeOf(config);
        const draft = await callOutlook({
          http,
          installed,
          saveInstalled,
          signal,
          scope: "Mail.ReadWrite",
          request: { method: "POST", path: "/messages", json: message },
        });
        const record = isRecord(draft) ? draft : {};
        return {
          output: {
            id: typeof record.id === "string" ? record.id : null,
            conversationId:
              typeof record.conversationId === "string" ? record.conversationId : null,
            webLink: typeof record.webLink === "string" ? record.webLink : null,
          },
        };
      },
    },
    get_email: {
      label: "Get Email",
      description: "Read one email, with its body and attachment list.",
      keyPrefix: "outlook_get",
      install: "account",
      docs: { result: emailDocs },
      output: emailOutput,
      sample: outlookSamples.email,
      config: z.object({
        messageId: z.json().default(""),
        format: z.enum(formats).default("text"),
      }),
      fields: [
        messageIdField,
        {
          kind: "select",
          name: "format",
          label: "Body format",
          options: [
            { value: "text", label: "Plain text" },
            { value: "html", label: "HTML" },
          ],
        },
      ],
      validate: (config) => (isBlank(config.messageId) ? "Enter a message ID." : null),
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const message = await callOutlook({
          http,
          installed,
          saveInstalled,
          signal,
          scope: "Mail.Read",
          request: {
            path: `/messages/${messageIdOf(config.messageId)}`,
            query: { $select: emailSelect, $expand: attachmentExpand },
            headers: { Prefer: `outlook.body-content-type="${config.format}"` },
          },
        });
        return { output: emailOf(message) };
      },
    },
    search_emails: {
      label: "Search Emails",
      description: "Find emails with an Outlook search query.",
      keyPrefix: "outlook_search",
      install: "account",
      docs: {
        result:
          "{ emails, count, hasMore }. Each email is { id, conversationId, subject, from, to, cc, receivedAt, isRead, hasAttachments, flagged, categories, preview, webLink }. Use Get Email for the full body.",
      },
      output: searchOutput,
      sample: outlookSamples.search,
      config: z.object({
        query: z.json().default(""),
        folder: z.json().default(""),
        status: z.enum(["any", "unread"]).default("any"),
        maxResults: z.json().default("10"),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "from:billing@example.com subject:invoice",
          help: "Any search you can type in Outlook. Leave empty for the latest emails.",
        },
        { ...folderField, help: "Optional. Leave empty to search every folder." },
        {
          kind: "select",
          name: "status",
          label: "Emails",
          options: [
            { value: "any", label: "All emails" },
            { value: "unread", label: "Only unread emails" },
          ],
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
      ],
      validate: (config) =>
        !isBlank(config.query) && config.status === "unread"
          ? "Only unread emails cannot be combined with a search. Clear the search, or leave Emails on All emails."
          : null,
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const call = { http, installed, saveInstalled, signal };
        const limit = limitOf(config.maxResults);
        const search = textOf(config.query).trim();
        if (search && config.status === "unread") {
          throw new Error("Only unread emails cannot be combined with a search.");
        }
        const folder = textOf(config.folder).trim();
        const folderId = folder ? await folderIdOf(call, folder) : null;
        const query: Record<string, string> = { $top: String(limit), $select: summarySelect };
        if (search) {
          query.$search = `"${search.replace(/["\\]/g, "\\$&")}"`;
        } else {
          query.$orderby = "receivedDateTime desc";
          if (config.status === "unread") {
            query.$filter = "receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false";
          }
        }
        const listed = await callOutlook({
          ...call,
          scope: "Mail.Read",
          request: {
            path: folderId ? `/mailFolders/${encodeURIComponent(folderId)}/messages` : "/messages",
            query,
          },
        });
        const emails = listOf(listed).map(summaryOf);
        return {
          output: {
            emails,
            count: emails.length,
            hasMore: isRecord(listed) && typeof listed["@odata.nextLink"] === "string",
          },
        };
      },
    },
    update_email: {
      label: "Update Email",
      description: "Mark, flag, move, categorize or delete an email.",
      keyPrefix: "outlook_update",
      install: "account",
      docs: {
        result:
          "The email after the change, in the same shape as a Search Emails result. Moving an email gives it a new id, so use the id in the result from then on. Delete only moves the email to Deleted Items.",
      },
      output: emailSummaryOutput,
      sample: outlookSamples.updated,
      config: z.object({
        messageId: z.json().default(""),
        action: z.enum(updateActions).default("mark_read"),
        folder: z.json().default(""),
        categories: z.json().default(""),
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
            { value: "flag", label: "Flag for follow-up" },
            { value: "unflag", label: "Remove flag" },
            { value: "archive", label: "Archive" },
            { value: "move_to_inbox", label: "Move to Inbox" },
            { value: "move_to_folder", label: "Move to a folder" },
            { value: "set_categories", label: "Set categories" },
            { value: "delete", label: "Move to Deleted Items" },
          ],
        },
        {
          ...folderField,
          showWhen: { field: "action", equals: ["move_to_folder"] },
        },
        {
          kind: "text",
          name: "categories",
          label: "Categories",
          placeholder: "Receipts, Clients",
          help: "Category names, separated by commas. These replace the email's categories. Leave empty to remove them all.",
          showWhen: { field: "action", equals: ["set_categories"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.messageId)) return "Enter a message ID.";
        return config.action === "move_to_folder" && isBlank(config.folder)
          ? "Enter a folder."
          : null;
      },
      run: async ({ config, installed, saveInstalled, http, signal }) => {
        const call = { http, installed, saveInstalled, signal };
        const id = messageIdOf(config.messageId);
        const destination =
          config.action === "move_to_folder"
            ? await folderIdOf(call, config.folder)
            : wellKnownMoves[config.action];
        if (destination) {
          const moved = await callOutlook({
            ...call,
            scope: "Mail.ReadWrite",
            request: {
              method: "POST",
              path: `/messages/${id}/move`,
              json: { destinationId: destination },
            },
          });
          return { output: summaryOf(moved) };
        }
        const changes: JsonRecord =
          config.action === "set_categories"
            ? { categories: categoriesOf(config.categories) }
            : (flagChanges[config.action] ?? {});
        const changed = await callOutlook({
          ...call,
          scope: "Mail.ReadWrite",
          request: { method: "PATCH", path: `/messages/${id}`, json: changes },
        });
        return { output: summaryOf(changed) };
      },
    },
    list_folders: {
      label: "List Folders",
      description: "List the mail folders in the Outlook account.",
      keyPrefix: "outlook_folders",
      install: "account",
      docs: {
        result:
          "{ folders, count }. Each folder is { id, name, path, unreadCount, totalCount }. Folders are listed up to three levels deep.",
      },
      output: foldersOutput,
      sample: outlookSamples.folders,
      config: z.object({}),
      fields: [],
      run: async ({ installed, saveInstalled, http, signal }) => {
        const { folders } = await foldersOf({ http, installed, saveInstalled, signal });
        return { output: { folders, count: folders.length } };
      },
    },
  },
});
