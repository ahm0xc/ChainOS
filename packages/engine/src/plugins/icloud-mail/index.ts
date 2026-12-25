import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { GraphNode, JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, PluginNet } from "../contract.ts";
import { templatedMailboxesOf } from "../gmail/mime.ts";
import type { Mailbox } from "../gmail/mime.ts";
import type { JsonRecord } from "../google/api.ts";
import { icloudMailSetup } from "../icloud/setup.ts";
import { attachmentsOf, bodyOf, isBlank, replySubjectOf } from "./compose.ts";
import { decodeEmailId, openEmail } from "./email-id.ts";
import { withImap } from "./imap.ts";
import type { ImapClient, SearchQuery } from "./imap.ts";
import {
  accountOf,
  credentialsOf,
  emailIdOf,
  emailOf,
  labelOf,
  mailboxOfAddress,
  notFoundMessage,
  resolveMailbox,
  specialMailboxIn,
  summaryOf,
} from "./message.ts";
import type { Account } from "./message.ts";
import { buildMessage } from "./mime-build.ts";
import type { OutgoingMessage } from "./mime-build.ts";
import { parseMessage } from "./mime-parse.ts";
import {
  draftOutput,
  emailOutput,
  emailSummaryOutput,
  mailboxesOutput,
  replyOutput,
  searchOutput,
  sentOutput,
  updatedOutput,
} from "./outputs.ts";
import { pollNewEmail } from "./poll.ts";
import { icloudMailSamples } from "./samples.ts";
import { sendSmtp } from "./smtp.ts";

const maxSearchResults = 50;
const maxStatusMailboxes = 50;

const formats = ["text", "html"] as const;
const choices = ["no", "yes"] as const;
const intervals = ["5", "15", "30", "60"] as const;

const updateActions = [
  "mark_read",
  "mark_unread",
  "flag",
  "unflag",
  "archive",
  "move_to_inbox",
  "move_to_mailbox",
  "trash",
] as const;

type UpdateAction = (typeof updateActions)[number];

const flagChanges: Partial<Record<UpdateAction, { add?: string; remove?: string }>> = {
  mark_read: { add: "\\Seen" },
  mark_unread: { remove: "\\Seen" },
  flag: { add: "\\Flagged" },
  unflag: { remove: "\\Flagged" },
};

const composeConfig = {
  to: z.json().default(""),
  cc: z.json().default(""),
  bcc: z.json().default(""),
  subject: z.json().default(""),
  body: z.json().default(""),
  format: z.enum(formats).default("text"),
  attachments: z.json().default(""),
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

const attachmentsField: FieldSpec = {
  kind: "text",
  name: "attachments",
  label: "Attachments",
  placeholder: "{{ nodes.drive_download_1.file }}",
  help: "Optional. A file from another node, or a list of files.",
};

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

const saveToSentField: FieldSpec = {
  kind: "select",
  name: "saveToSent",
  label: "Copy to Sent Messages",
  help: "iCloud Mail normally files email sent this way in Sent Messages by itself. Choose Yes only if your sent emails are missing there.",
  options: [
    { value: "no", label: "No" },
    { value: "yes", label: "Yes" },
  ],
};

const messageIdField: FieldSpec = {
  kind: "text",
  name: "messageId",
  label: "Message ID",
  placeholder: "{{ trigger.id }}",
  help: "The iCloud Mail ID of the email, as returned by New Email, Search Emails or Get Email.",
};

const mailboxField: FieldSpec = {
  kind: "text",
  name: "mailbox",
  label: "Mailbox",
  placeholder: "INBOX",
  help: "A mailbox name such as INBOX or Clients/Acme, or sent, drafts, trash, junk or archive. Run List Mailboxes to see them.",
};

const emailDocs =
  "{ id, mailbox, from, to, cc, subject, date, receivedAt, snippet, isRead, flagged, answered, isDraft, size } of the email. Get Email also returns bcc, replyTo, messageId, inReplyTo, references, sentAt, text, html, attachments and truncated.";

function messageIdOf(value: JsonValue) {
  const id = textOf(value).trim();
  if (!id) throw new Error("Enter a message ID.");
  decodeEmailId(id);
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

function dateOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) {
    throw new Error(`${label} must be a date such as 2026-01-15.`);
  }
  return text;
}

function validateCompose(config: Record<string, JsonValue>) {
  if (isBlank(config.to) && isBlank(config.cc) && isBlank(config.bcc)) {
    return "Enter at least one recipient.";
  }
  return isBlank(config.subject) && isBlank(config.body) ? "Enter a subject or a message." : null;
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

async function saveSentCopy(client: ImapClient, message: OutgoingMessage) {
  const sent = specialMailboxIn(await client.listMailboxes(), "sent");
  await client.append(sent, buildMessage({ ...message, includeBcc: true }).bytes, {
    flags: ["\\Seen"],
  });
}

// The email has already left, so a failure here must not make the node fail and send it again.
async function sentCopyWarningOf(save: () => Promise<void>) {
  try {
    await save();
    return null;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `The email was sent, but no copy was saved in Sent Messages. ${reason}`;
  }
}

async function recipientsOf(
  { node, evaluate }: { node: GraphNode; evaluate: Evaluate },
  config: { to: JsonValue; cc: JsonValue; bcc: JsonValue },
) {
  return {
    to: await templatedMailboxesOf(config.to, node.config.to, evaluate, "To"),
    cc: await templatedMailboxesOf(config.cc, node.config.cc, evaluate, "Cc"),
    bcc: await templatedMailboxesOf(config.bcc, node.config.bcc, evaluate, "Bcc"),
  };
}

async function send(
  context: { net: PluginNet; signal?: AbortSignal },
  account: Account,
  message: OutgoingMessage,
) {
  const built = buildMessage(message);
  await sendSmtp(
    context.net,
    credentialsOf(account),
    { from: account.from.email, recipients: built.recipients },
    built.bytes,
    context.signal,
  );
  return { ...message, messageId: built.messageId, date: message.date };
}

async function destinationOf(client: ImapClient, action: UpdateAction, mailbox: string) {
  if (action === "move_to_inbox") return "INBOX";
  if (action === "move_to_mailbox") {
    if (!mailbox.trim()) throw new Error("Enter a mailbox.");
    return resolveMailbox(client, mailbox);
  }
  const use = action === "archive" ? "archive" : "trash";
  return specialMailboxIn(await client.listMailboxes(), use);
}

export const icloudMailPlugin = definePlugin({
  id: "icloud-mail",
  name: "iCloud Mail",
  description: "Send, read, search and organize email in an iCloud Mail account.",
  icon: "EnvelopeSimple",
  hosts: ["imap.mail.me.com", "smtp.mail.me.com"],
  installs: {
    account: {
      label: "iCloud Mail account",
      description: "Send, read, search and organize email in one iCloud Mail account.",
      setupGuide: "/general/plugins/icloud-mail/#set-up",
      setup: icloudMailSetup,
      fields: [
        {
          kind: "text",
          name: "appleId",
          label: "Apple Account email",
          placeholder: "jane.doe@icloud.com",
          help: "If your Apple Account uses an email from another provider, enter your iCloud Mail address instead.",
        },
        {
          kind: "secret",
          name: "password",
          label: "App-specific password",
          placeholder: "abcd-efgh-ijkl-mnop",
        },
        {
          kind: "text",
          name: "sendFrom",
          label: "Send from",
          placeholder: "Jane Doe <jane@example.com>",
          help: "An alias or custom domain address of this account to send from. Leave empty to send from the Apple Account email.",
          optional: true,
        },
      ],
      test: async ({ values, net, signal }) => {
        const account = accountOf(values);
        const mailboxes = await withImap(net, credentialsOf(account), signal, (client) =>
          client.listMailboxes(),
        );
        const found = mailboxes.length === 1 ? "1 mailbox" : `${mailboxes.length} mailboxes`;
        return `Connected as ${account.email}. Found ${found}.`;
      },
    },
  },
  triggers: {
    new_email: {
      kind: "poll",
      label: "New Email",
      description: "Start the workflow when an email arrives in a mailbox.",
      keyPrefix: "icloud_mail_new_email",
      install: "account",
      docs: {
        result: `${emailDocs} With Content set to Headers only, the email has no text, html or attachments and snippet is null. iCloud Mail is checked on a timer while the workflow is published and on. Emails that arrive while it is off are skipped, and an email can occasionally start two runs.`,
      },
      output: (config) => (config.content === "headers" ? emailSummaryOutput : emailOutput),
      sample: (config) =>
        config.content === "headers" ? icloudMailSamples.summary : icloudMailSamples.email,
      config: z.object({
        mailbox: z.json().default("INBOX"),
        from: z.json().default(""),
        subject: z.json().default(""),
        status: z.enum(["any", "unread"]).default("any"),
        content: z.enum(["full", "headers"]).default("full"),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        mailboxField,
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
          help: "Your plan may set a longer minimum.",
          options: [
            { value: "5", label: "5 minutes" },
            { value: "15", label: "15 minutes" },
            { value: "30", label: "30 minutes" },
            { value: "60", label: "Hour" },
          ],
        },
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, installed, net, signal, state, limit }) =>
        pollNewEmail({
          net,
          installed,
          signal,
          state,
          limit,
          filters: {
            mailbox: textOf(config.mailbox),
            from: textOf(config.from),
            subject: textOf(config.subject),
            status: config.status,
            content: config.content,
          },
        }),
    },
  },
  actions: {
    send_email: {
      label: "Send Email",
      description: "Send an email from your iCloud Mail account.",
      keyPrefix: "icloud_mail_send",
      install: "account",
      docs: {
        result:
          "{ sent, messageId, subject, from, to, cc, warning }. messageId is the Message-ID header. iCloud Mail does not return an ID for sent email. warning is set when the email was sent but the copy in Sent Messages could not be saved.",
      },
      output: sentOutput,
      sample: icloudMailSamples.sent,
      config: z.object({
        ...composeConfig,
        replyTo: z.json().default(""),
        saveToSent: z.enum(choices).default("no"),
      }),
      fields: [
        ...recipientFields,
        ...bodyFields,
        attachmentsField,
        {
          kind: "text",
          name: "replyTo",
          label: "Reply-To",
          help: "Optional. Where replies should go.",
        },
        saveToSentField,
      ],
      validate: validateCompose,
      run: async ({ config, installed, net, files, limits, signal, node, evaluate }) => {
        const account = accountOf(installed);
        const { to, cc, bcc } = await recipientsOf({ node, evaluate }, config);
        if (to.length + cc.length + bcc.length === 0) {
          throw new Error("Enter at least one recipient.");
        }
        const subject = textOf(config.subject);
        const sent = await send({ net, signal }, account, {
          from: account.from,
          to,
          cc,
          bcc,
          replyTo: await templatedMailboxesOf(
            config.replyTo,
            node.config.replyTo,
            evaluate,
            "Reply-To",
          ),
          subject,
          ...bodyOf(config.body, config.format),
          attachments: await attachmentsOf(config.attachments, files, limits),
          date: new Date(),
        });
        const warning =
          config.saveToSent === "yes"
            ? await sentCopyWarningOf(() =>
                withImap(net, credentialsOf(account), signal, (client) =>
                  saveSentCopy(client, sent),
                ),
              )
            : null;
        return {
          output: {
            sent: true,
            messageId: sent.messageId,
            subject,
            from: labelOf(account.from),
            to: to.map(labelOf),
            cc: cc.map(labelOf),
            warning,
          },
        };
      },
    },
    reply_to_email: {
      label: "Reply to Email",
      description: "Reply to an email in its conversation.",
      keyPrefix: "icloud_mail_reply",
      install: "account",
      docs: {
        result:
          "{ sent, messageId, repliedTo, subject, to, cc, warning } of the reply. repliedTo is the ID of the email that was answered, which is marked as answered. warning is set when the reply was sent but the copy in Sent Messages could not be saved.",
      },
      output: replyOutput,
      sample: icloudMailSamples.reply,
      config: z.object({
        messageId: z.json().default(""),
        body: z.json().default(""),
        format: z.enum(formats).default("text"),
        recipients: z.enum(["sender", "all"]).default("sender"),
        attachments: z.json().default(""),
        saveToSent: z.enum(choices).default("no"),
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
        attachmentsField,
        saveToSentField,
      ],
      validate: (config) =>
        isBlank(config.messageId)
          ? "Enter a message ID."
          : isBlank(config.body)
            ? "Enter a message."
            : null,
      run: async ({ config, installed, net, files, limits, signal }) => {
        const account = accountOf(installed);
        const id = messageIdOf(config.messageId);
        const attachments = await attachmentsOf(config.attachments, files, limits);
        return withImap(net, credentialsOf(account), signal, async (client) => {
          const ref = await openEmail(client, id, { writable: true });
          const [original] = await client.fetch(ref.mailbox, [ref.uid], { body: "headers" });
          if (!original?.raw) throw new Error(notFoundMessage(id));
          const parsed = parseMessage(original.raw);
          const own = new Set(
            [account.email, account.from.email].map((address) => address.toLowerCase()),
          );
          const sender = (parsed.replyTo.length > 0 ? parsed.replyTo : parsed.from).map(
            mailboxOfAddress,
          );
          const to = withoutRepeats(sender, new Set());
          if (to.length === 0) throw new Error("The email has no sender to reply to.");
          const everyone =
            config.recipients === "all" ? [...parsed.to, ...parsed.cc].map(mailboxOfAddress) : [];
          const cc = withoutRepeats(
            everyone,
            new Set([...own, ...to.map((item) => item.email.toLowerCase())]),
          );
          const references = [...parsed.references];
          if (parsed.messageId && !references.includes(parsed.messageId)) {
            references.push(parsed.messageId);
          }
          const subject = replySubjectOf(parsed.subject);
          const sent = await send({ net, signal }, account, {
            from: account.from,
            to,
            cc,
            subject,
            ...bodyOf(config.body, config.format),
            attachments,
            inReplyTo: parsed.messageId,
            references,
            date: new Date(),
          });
          await client.addFlags(ref.mailbox, [ref.uid], ["\\Answered"]).catch(() => undefined);
          const warning =
            config.saveToSent === "yes"
              ? await sentCopyWarningOf(() => saveSentCopy(client, sent))
              : null;
          return {
            output: {
              sent: true,
              messageId: sent.messageId,
              repliedTo: id,
              subject,
              to: to.map(labelOf),
              cc: cc.map(labelOf),
              warning,
            },
          };
        });
      },
    },
    create_draft: {
      label: "Create Draft",
      description: "Save an email as a draft without sending it.",
      keyPrefix: "icloud_mail_draft",
      install: "account",
      docs: { result: "{ id, messageId, mailbox } of the draft." },
      output: draftOutput,
      sample: icloudMailSamples.draft,
      config: z.object(composeConfig),
      fields: [...recipientFields, ...bodyFields, attachmentsField],
      validate: (config) =>
        isBlank(config.subject) && isBlank(config.body) ? "Enter a subject or a message." : null,
      run: async ({ config, installed, net, files, limits, signal, node, evaluate }) => {
        const account = accountOf(installed);
        const built = buildMessage({
          from: account.from,
          ...(await recipientsOf({ node, evaluate }, config)),
          subject: textOf(config.subject),
          ...bodyOf(config.body, config.format),
          attachments: await attachmentsOf(config.attachments, files, limits),
          includeBcc: true,
        });
        return withImap(net, credentialsOf(account), signal, async (client) => {
          const drafts = specialMailboxIn(await client.listMailboxes(), "drafts");
          const appended = await client.append(drafts, built.bytes, {
            flags: ["\\Draft", "\\Seen"],
          });
          return {
            output: {
              id: appended ? emailIdOf(drafts, appended.uidValidity, appended.uid) : null,
              messageId: built.messageId,
              mailbox: drafts,
            },
          };
        });
      },
    },
    get_email: {
      label: "Get Email",
      description: "Read one email, with its text, HTML and attachment list.",
      keyPrefix: "icloud_mail_get",
      install: "account",
      docs: { result: emailDocs },
      output: emailOutput,
      sample: icloudMailSamples.email,
      config: z.object({ messageId: z.json().default("") }),
      fields: [messageIdField],
      validate: (config) => (isBlank(config.messageId) ? "Enter a message ID." : null),
      run: async ({ config, installed, net, signal }) => {
        const account = accountOf(installed);
        const id = messageIdOf(config.messageId);
        return withImap(net, credentialsOf(account), signal, async (client) => {
          const ref = await openEmail(client, id);
          const [message] = await client.fetch(ref.mailbox, [ref.uid], { body: "full" });
          if (!message) throw new Error(notFoundMessage(id));
          return { output: emailOf(ref.mailbox, ref.uidValidity, message) };
        });
      },
    },
    search_emails: {
      label: "Search Emails",
      description: "Find emails in a mailbox by sender, subject, text, status or date.",
      keyPrefix: "icloud_mail_search",
      install: "account",
      docs: {
        result:
          "{ emails, count, hasMore }. Each email is { id, mailbox, from, to, cc, subject, date, receivedAt, snippet, isRead, flagged, answered, isDraft, size }, newest first, and snippet is null. Use Get Email for the full text.",
      },
      output: searchOutput,
      sample: icloudMailSamples.search,
      config: z.object({
        mailbox: z.json().default("INBOX"),
        from: z.json().default(""),
        to: z.json().default(""),
        subject: z.json().default(""),
        text: z.json().default(""),
        status: z.enum(["any", "unread", "flagged"]).default("any"),
        since: z.json().default(""),
        before: z.json().default(""),
        maxResults: z.json().default("10"),
      }),
      fields: [
        mailboxField,
        {
          kind: "text",
          name: "from",
          label: "From",
          placeholder: "billing@example.com",
          help: "Optional. Part of the sender's name or address.",
        },
        {
          kind: "text",
          name: "to",
          label: "To",
          help: "Optional. Part of a recipient's name or address.",
        },
        {
          kind: "text",
          name: "subject",
          label: "Subject",
          help: "Optional. Text the subject contains.",
        },
        {
          kind: "text",
          name: "text",
          label: "Contains",
          help: "Optional. Text anywhere in the email, including its headers.",
        },
        {
          kind: "select",
          name: "status",
          label: "Emails",
          options: [
            { value: "any", label: "All emails" },
            { value: "unread", label: "Only unread emails" },
            { value: "flagged", label: "Only flagged emails" },
          ],
        },
        {
          kind: "text",
          name: "since",
          label: "Since",
          placeholder: "2026-01-01",
          help: "Optional. Emails received on or after this date.",
        },
        {
          kind: "text",
          name: "before",
          label: "Before",
          placeholder: "2026-02-01",
          help: "Optional. Emails received before this date.",
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
      ],
      run: async ({ config, installed, net, signal }) => {
        const account = accountOf(installed);
        const limit = limitOf(config.maxResults);
        const query: SearchQuery = {
          from: textOf(config.from),
          to: textOf(config.to),
          subject: textOf(config.subject),
          text: textOf(config.text),
          since: dateOf(config.since, "Since"),
          before: dateOf(config.before, "Before"),
          ...(config.status === "unread" ? { seen: false } : {}),
          ...(config.status === "flagged" ? { flagged: true } : {}),
        };
        return withImap(net, credentialsOf(account), signal, async (client) => {
          const mailbox = await resolveMailbox(client, textOf(config.mailbox));
          const info = await client.select(mailbox, { readOnly: true });
          const uids = await client.search(info.name, query);
          const newest = uids.slice(-limit).reverse();
          const fetched = await client.fetch(info.name, newest, { body: "headers" });
          const byUid = new Map(fetched.map((message) => [message.uid, message]));
          const emails = newest.flatMap((uid) => {
            const message = byUid.get(uid);
            return message ? [summaryOf(info.name, info.uidValidity, message)] : [];
          });
          return {
            output: { emails, count: emails.length, hasMore: uids.length > newest.length },
          };
        });
      },
    },
    update_email: {
      label: "Update Email",
      description: "Mark, flag, move, archive or trash an email.",
      keyPrefix: "icloud_mail_update",
      install: "account",
      docs: {
        result:
          "The email after the change, in the same shape as a Search Emails result. Moving an email gives it a new id, so use the id in the result from then on. id is null when iCloud Mail does not report the new one. Move to Trash only moves the email to Trash.",
      },
      output: updatedOutput,
      sample: icloudMailSamples.updated,
      config: z.object({
        messageId: z.json().default(""),
        action: z.enum(updateActions).default("mark_read"),
        mailbox: z.json().default(""),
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
            { value: "flag", label: "Flag" },
            { value: "unflag", label: "Remove flag" },
            { value: "archive", label: "Archive" },
            { value: "move_to_inbox", label: "Move to Inbox" },
            { value: "move_to_mailbox", label: "Move to a mailbox" },
            { value: "trash", label: "Move to Trash" },
          ],
        },
        {
          ...mailboxField,
          placeholder: "Clients/Acme",
          showWhen: { field: "action", equals: ["move_to_mailbox"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.messageId)) return "Enter a message ID.";
        return config.action === "move_to_mailbox" && isBlank(config.mailbox)
          ? "Enter a mailbox."
          : null;
      },
      run: async ({ config, installed, net, signal }) => {
        const account = accountOf(installed);
        const id = messageIdOf(config.messageId);
        return withImap(net, credentialsOf(account), signal, async (client) => {
          const ref = await openEmail(client, id, { writable: true });
          const flags = flagChanges[config.action];
          if (flags) {
            if (flags.add) await client.addFlags(ref.mailbox, [ref.uid], [flags.add]);
            if (flags.remove) await client.removeFlags(ref.mailbox, [ref.uid], [flags.remove]);
            const [changed] = await client.fetch(ref.mailbox, [ref.uid], { body: "headers" });
            if (!changed) throw new Error(notFoundMessage(id));
            return { output: summaryOf(ref.mailbox, ref.uidValidity, changed) };
          }
          const destination = await destinationOf(client, config.action, textOf(config.mailbox));
          const [before] = await client.fetch(ref.mailbox, [ref.uid], { body: "headers" });
          if (!before) throw new Error(notFoundMessage(id));
          const summary = summaryOf(ref.mailbox, ref.uidValidity, before);
          if (destination === ref.mailbox) return { output: summary };
          const moved = await client.move(ref.mailbox, [ref.uid], destination);
          const uid = moved.uids.find((item) => item.from === ref.uid)?.to;
          const output: JsonRecord = {
            ...summary,
            id: moved.uidValidity && uid ? emailIdOf(destination, moved.uidValidity, uid) : null,
            mailbox: destination,
          };
          return { output };
        });
      },
    },
    list_mailboxes: {
      label: "List Mailboxes",
      description: "List the mailboxes in the iCloud Mail account.",
      keyPrefix: "icloud_mail_mailboxes",
      install: "account",
      docs: {
        result: `{ mailboxes, count }. Each mailbox is { name, specialUse, selectable, totalCount, unreadCount }. specialUse is inbox, sent, drafts, trash, junk, archive or null. Counts are null for mailboxes that cannot hold emails, and after the first ${maxStatusMailboxes} mailboxes.`,
      },
      output: mailboxesOutput,
      sample: icloudMailSamples.mailboxes,
      config: z.object({}),
      fields: [],
      run: async ({ installed, net, signal }) => {
        const account = accountOf(installed);
        return withImap(net, credentialsOf(account), signal, async (client) => {
          const listed = await client.listMailboxes();
          const mailboxes: JsonRecord[] = [];
          let counted = 0;
          for (const mailbox of listed) {
            const status =
              mailbox.selectable && counted++ < maxStatusMailboxes
                ? await client.status(mailbox.name).catch(() => null)
                : null;
            mailboxes.push({
              name: mailbox.name,
              specialUse: mailbox.specialUse,
              selectable: mailbox.selectable,
              totalCount: status?.messages ?? null,
              unreadCount: status?.unseen ?? null,
            });
          }
          return { output: { mailboxes, count: mailboxes.length } };
        });
      },
    },
  },
});
