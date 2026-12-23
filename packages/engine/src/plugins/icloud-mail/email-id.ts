import type { JsonValue } from "../../graph.ts";
import type { ImapClient } from "./imap.ts";

export type EmailRef = { mailbox: string; uidValidity: number; uid: number };

export type MailCursor = { uidValidity: number; uidNext: number };

export type NewMail = { uids: number[]; cursor: MailCursor; rebaselined: boolean };

const maxUid = 0xffffffff;
const defaultNewMailLimit = 50;

function isUid(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= maxUid;
}

// The mailbox name goes first and may itself contain ":", so the two numbers are read from the end.
export function encodeEmailId(ref: EmailRef) {
  return `${ref.mailbox}:${ref.uidValidity}:${ref.uid}`;
}

export function decodeEmailId(id: string): EmailRef {
  const trimmed = id.trim();
  const match = trimmed.match(/^(.+):(\d{1,10}):(\d{1,10})$/);
  const mailbox = match?.[1] ?? "";
  const uidValidity = Number(match?.[2]);
  const uid = Number(match?.[3]);
  if (!match || !mailbox.trim() || !isUid(uidValidity) || !isUid(uid)) {
    throw new Error(
      `${trimmed || "An empty value"} is not an iCloud Mail email ID. Use the id returned by another iCloud Mail step, such as INBOX:1712345678:42.`,
    );
  }
  return { mailbox, uidValidity, uid };
}

export async function openEmail(
  client: ImapClient,
  id: string,
  options: { writable?: boolean } = {},
): Promise<EmailRef> {
  const ref = decodeEmailId(id);
  const info = await client.select(ref.mailbox, { readOnly: !options.writable });
  if (info.uidValidity !== ref.uidValidity) {
    throw new Error(
      `The email ID ${encodeEmailId(ref)} no longer points at an email, because iCloud renumbered the mailbox "${ref.mailbox}". Look the email up again to get its new ID.`,
    );
  }
  return { ...ref, mailbox: info.name };
}

export function mailCursorOf(value: JsonValue | undefined): MailCursor | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { uidValidity, uidNext } = value;
  if (typeof uidValidity !== "number" || typeof uidNext !== "number") return null;
  return isUid(uidValidity) && uidNext > 0 ? { uidValidity, uidNext } : null;
}

// A changed UIDVALIDITY means every UID in the mailbox was reassigned, so it starts over from the
// current end instead of treating the whole mailbox as new.
export async function newMailSince(
  client: ImapClient,
  mailbox: string,
  cursor: MailCursor | null,
  options: { limit?: number } = {},
): Promise<NewMail> {
  const status = await client.status(mailbox);
  if (!cursor || cursor.uidValidity !== status.uidValidity) {
    return {
      uids: [],
      cursor: { uidValidity: status.uidValidity, uidNext: status.uidNext },
      rebaselined: cursor !== null,
    };
  }
  if (status.uidNext <= cursor.uidNext) return { uids: [], cursor, rebaselined: false };
  const found = (await client.search(mailbox, { uids: `${cursor.uidNext}:*` })).filter(
    (uid) => uid >= cursor.uidNext,
  );
  const limit = Math.max(1, options.limit ?? defaultNewMailLimit);
  const uids = found.slice(0, limit);
  const last = uids[uids.length - 1];
  const uidNext =
    found.length > uids.length && last !== undefined
      ? last + 1
      : Math.max(status.uidNext, (found[found.length - 1] ?? 0) + 1);
  return { uids, cursor: { uidValidity: status.uidValidity, uidNext }, rebaselined: false };
}
