import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { parseMailbox } from "../gmail/mime.ts";
import type { Mailbox } from "../gmail/mime.ts";
import type { JsonRecord } from "../google/api.ts";
import { encodeEmailId } from "./email-id.ts";
import type { FetchedMessage, ImapClient, ImapMailbox, SpecialUse } from "./imap.ts";
import { specialMailbox } from "./imap.ts";
import { formatAddress, parseMessage } from "./mime-parse.ts";
import type { ParsedAddress } from "./mime-parse.ts";

export type Account = { email: string; password: string; from: Mailbox };

const mailboxAliases: Record<string, SpecialUse> = {
  sent: "sent",
  "sent messages": "sent",
  "sent items": "sent",
  "sent mail": "sent",
  trash: "trash",
  bin: "trash",
  deleted: "trash",
  "deleted messages": "trash",
  "deleted items": "trash",
  drafts: "drafts",
  draft: "drafts",
  junk: "junk",
  spam: "junk",
  "junk mail": "junk",
  archive: "archive",
};

const specialLabels: Record<SpecialUse, string> = {
  inbox: "Inbox",
  sent: "Sent Messages",
  trash: "Trash",
  drafts: "Drafts",
  junk: "Junk",
  archive: "Archive",
};

export function accountOf(installed: InstallValues | null | undefined): Account {
  const email = installed?.appleId?.trim() ?? "";
  const password = installed?.password?.trim() ?? "";
  if (!email || !password) {
    throw new Error("The plugin has no Apple Account email or app-specific password.");
  }
  const sendFrom = installed?.sendFrom?.trim();
  if (!sendFrom) return { email, password, from: { name: "", email } };
  try {
    return { email, password, from: parseMailbox(sendFrom) };
  } catch {
    throw new Error(
      `Send from in the plugin is ${sendFrom}, which is not an email address. Add the plugin again with a valid address, or leave Send from empty.`,
    );
  }
}

export function credentialsOf(account: Account) {
  return { email: account.email, password: account.password };
}

export function labelOf(mailbox: Mailbox) {
  return mailbox.name ? `${mailbox.name} <${mailbox.email}>` : mailbox.email;
}

export function mailboxOfAddress(address: ParsedAddress): Mailbox {
  return { name: address.name, email: address.address };
}

export function mailboxIn(mailboxes: ImapMailbox[], wanted: string) {
  const lower = wanted.toLowerCase();
  const alias = mailboxAliases[lower];
  const found =
    mailboxes.find((mailbox) => mailbox.name === wanted) ??
    mailboxes.find((mailbox) => mailbox.name.toLowerCase() === lower) ??
    (alias ? specialMailbox(mailboxes, alias) : null);
  if (!found) {
    throw new Error(
      `iCloud Mail has no mailbox called ${wanted}. Run List Mailboxes to see the names.`,
    );
  }
  if (!found.selectable) {
    throw new Error(
      `${found.name} is a folder that cannot hold emails. Choose a mailbox inside it.`,
    );
  }
  return found;
}

export async function resolveMailbox(client: ImapClient, value: string) {
  const wanted = value.trim();
  if (!wanted || wanted.toLowerCase() === "inbox") return "INBOX";
  return mailboxIn(await client.listMailboxes(), wanted).name;
}

export function specialMailboxIn(mailboxes: ImapMailbox[], use: SpecialUse) {
  const found = specialMailbox(mailboxes, use);
  if (!found) {
    throw new Error(`This iCloud Mail account has no ${specialLabels[use]} mailbox.`);
  }
  return found.name;
}

function addressesText(list: ParsedAddress[]) {
  return list.length > 0 ? list.map(formatAddress).join(", ") : null;
}

function hasFlag(message: FetchedMessage, flag: string) {
  return message.flags.some((item) => item.toLowerCase() === flag.toLowerCase());
}

export function emailIdOf(mailbox: string, uidValidity: number, uid: number) {
  return encodeEmailId({ mailbox, uidValidity, uid });
}

export function summaryOf(
  mailbox: string,
  uidValidity: number,
  message: FetchedMessage,
): JsonRecord {
  const parsed = message.raw ? parseMessage(message.raw) : null;
  return {
    id: emailIdOf(mailbox, uidValidity, message.uid),
    mailbox,
    from: addressesText(parsed?.from ?? []),
    to: addressesText(parsed?.to ?? []),
    cc: addressesText(parsed?.cc ?? []),
    subject: parsed ? parsed.subject : null,
    date: parsed?.dateRaw ?? null,
    receivedAt: message.internalDate,
    snippet: null,
    isRead: hasFlag(message, "\\Seen"),
    flagged: hasFlag(message, "\\Flagged"),
    answered: hasFlag(message, "\\Answered"),
    isDraft: hasFlag(message, "\\Draft"),
    size: message.size,
  };
}

export function emailOf(mailbox: string, uidValidity: number, message: FetchedMessage): JsonRecord {
  const parsed = message.raw ? parseMessage(message.raw) : null;
  const summary = summaryOf(mailbox, uidValidity, message);
  const truncated = message.truncated || !parsed;
  return {
    ...summary,
    snippet: truncated ? "" : (parsed?.snippet ?? ""),
    bcc: (parsed?.bcc ?? []).map(formatAddress),
    replyTo: (parsed?.replyTo ?? []).map(formatAddress),
    messageId: parsed?.messageId ?? null,
    inReplyTo: parsed?.inReplyTo ?? null,
    references: parsed?.references ?? [],
    sentAt: parsed?.date ?? null,
    text: truncated ? "" : (parsed?.text ?? ""),
    html: truncated ? "" : (parsed?.html ?? ""),
    attachments: truncated
      ? []
      : (parsed?.attachments ?? []).map((attachment): JsonValue => ({
          filename: attachment.filename,
          mimeType: attachment.mimeType,
          size: attachment.size,
          isInline: attachment.inline,
        })),
    truncated,
  };
}

export function notFoundMessage(id: string) {
  return `iCloud Mail has no email with the ID ${id}. It may have been moved or deleted.`;
}
