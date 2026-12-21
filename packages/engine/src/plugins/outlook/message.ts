import type { JsonValue } from "../../graph.ts";
import type { Mailbox } from "../gmail/mime.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

export const summarySelect = [
  "id",
  "conversationId",
  "subject",
  "from",
  "toRecipients",
  "ccRecipients",
  "receivedDateTime",
  "isRead",
  "isDraft",
  "hasAttachments",
  "importance",
  "flag",
  "categories",
  "parentFolderId",
  "bodyPreview",
  "webLink",
].join(",");

export const emailSelect = [
  summarySelect,
  "bccRecipients",
  "replyTo",
  "sentDateTime",
  "internetMessageId",
  "body",
].join(",");

export const attachmentExpand = "attachments($select=id,name,contentType,size,isInline)";

function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

function addressOf(value: JsonValue | undefined) {
  const address = isRecord(value) && isRecord(value.emailAddress) ? value.emailAddress : null;
  if (!address || typeof address.address !== "string" || !address.address) return null;
  return typeof address.name === "string" && address.name && address.name !== address.address
    ? `${address.name} <${address.address}>`
    : address.address;
}

function addressesOf(value: JsonValue | undefined) {
  return (Array.isArray(value) ? value : []).flatMap((item) => addressOf(item) ?? []);
}

function stringsOf(value: JsonValue | undefined) {
  return (Array.isArray(value) ? value : []).filter((item) => typeof item === "string");
}

export function recipientsOf(mailboxes: Mailbox[]): JsonValue {
  return mailboxes.map((mailbox) => ({
    emailAddress: { address: mailbox.email, ...(mailbox.name ? { name: mailbox.name } : {}) },
  }));
}

export function summaryOf(message: JsonValue): JsonRecord {
  const record = isRecord(message) ? message : {};
  const flag = isRecord(record.flag) ? record.flag : {};
  return {
    id: stringOf(record.id),
    conversationId: stringOf(record.conversationId),
    subject: stringOf(record.subject),
    from: addressOf(record.from),
    to: addressesOf(record.toRecipients),
    cc: addressesOf(record.ccRecipients),
    receivedAt: stringOf(record.receivedDateTime),
    isRead: typeof record.isRead === "boolean" ? record.isRead : null,
    isDraft: typeof record.isDraft === "boolean" ? record.isDraft : null,
    hasAttachments: record.hasAttachments === true,
    importance: stringOf(record.importance),
    flagged: flag.flagStatus === "flagged",
    categories: stringsOf(record.categories),
    folderId: stringOf(record.parentFolderId),
    preview: stringOf(record.bodyPreview),
    webLink: stringOf(record.webLink),
  };
}

function attachmentsOf(message: JsonRecord) {
  return (Array.isArray(message.attachments) ? message.attachments : []).flatMap((item) =>
    isRecord(item)
      ? [
          {
            id: stringOf(item.id),
            name: stringOf(item.name) ?? "",
            contentType: stringOf(item.contentType) ?? "",
            size: typeof item.size === "number" ? item.size : 0,
            isInline: item.isInline === true,
          },
        ]
      : [],
  );
}

export function emailOf(message: JsonValue): JsonRecord {
  const record = isRecord(message) ? message : {};
  const body = isRecord(record.body) ? record.body : {};
  return {
    ...summaryOf(message),
    bcc: addressesOf(record.bccRecipients),
    replyTo: addressesOf(record.replyTo),
    messageId: stringOf(record.internetMessageId),
    sentAt: stringOf(record.sentDateTime),
    body: stringOf(body.content) ?? "",
    bodyFormat: body.contentType === "html" ? "html" : "text",
    attachments: attachmentsOf(record),
  };
}

export function labelOf(mailbox: Mailbox) {
  return mailbox.name ? `${mailbox.name} <${mailbox.email}>` : mailbox.email;
}
