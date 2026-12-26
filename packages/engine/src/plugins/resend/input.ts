import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { isFileValue, megabytesOf } from "../files.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const maxRecipients = 50;

export const maxBatchEmails = 100;

const maxTagLength = 256;

const maxIdempotencyKeyLength = 256;

const maxAttachmentBytes = 40 * 1024 * 1024;

const tagPattern = /^[A-Za-z0-9_-]+$/;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalText(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requiredText(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function pathIdOf(value: JsonValue | undefined, label: string) {
  return encodeURIComponent(requiredText(value, label));
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

// An address is either bare or written as Name <address>. The checks walk the text once, so a
// long hostile value costs no more than its length.
export function isAddress(text: string) {
  const open = text.lastIndexOf("<");
  const address = open >= 0 && text.endsWith(">") ? text.slice(open + 1, -1) : text;
  const at = address.indexOf("@");
  if (at < 1 || at !== address.lastIndexOf("@")) return false;
  const domain = address.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return dot > 0 && dot < domain.length - 1 && !/[\s<>,]/.test(address);
}

export function addressesOf(value: JsonValue | undefined, label: string) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,;]/);
  const addresses = [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
  const invalid = addresses.find((address) => !isAddress(address));
  if (invalid) {
    throw new Error(
      `${invalid} in ${label} is not an email address. Use ada@example.com or Ada <ada@example.com>.`,
    );
  }
  if (addresses.length > maxRecipients) {
    throw new Error(`${label} takes at most ${maxRecipients} addresses.`);
  }
  return addresses;
}

export function senderOf(value: JsonValue | undefined) {
  const sender = requiredText(value, "a From address");
  if (!isAddress(sender)) {
    throw new Error(
      `${sender} is not a From address. Use hello@example.com or Acme <hello@example.com>.`,
    );
  }
  return sender;
}

export function objectOf(value: JsonValue | undefined, label: string): JsonRecord | null {
  if (isBlank(value)) return null;
  let parsed: JsonValue | undefined = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON. Use an object such as { "plan": "pro" }.`);
    }
  }
  if (!isRecord(parsed)) {
    throw new Error(`${label} must be a JSON object such as { "plan": "pro" }.`);
  }
  return parsed;
}

function tagPairsOf(value: JsonValue | undefined): [string, string][] {
  if (isBlank(value)) return [];
  if (isRecord(value)) return Object.entries(value).map(([name, item]) => [name, textOf(item)]);
  if (Array.isArray(value)) {
    return value.flatMap((item): [string, string][] => {
      if (isRecord(item)) return [[textOf(item.name ?? ""), textOf(item.value ?? "")]];
      return tagPairsOf(item);
    });
  }
  const text = textOf(value ?? "").trim();
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      return tagPairsOf(JSON.parse(text) as JsonValue);
    } catch {
      throw new Error("Tags are not valid JSON. Use lines such as category=welcome instead.");
    }
  }
  return text
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cut = line.search(/[=:]/);
      if (cut < 0) throw new Error(`The tag ${line} has no value. Write it as name=value.`);
      return [line.slice(0, cut).trim(), line.slice(cut + 1).trim()];
    });
}

export function tagsOf(value: JsonValue | undefined) {
  return tagPairsOf(value).map(([name, tagValue]) => {
    for (const part of [name, tagValue]) {
      if (!tagPattern.test(part) || part.length > maxTagLength) {
        throw new Error(
          `The tag ${name}=${tagValue} is not valid. Tag names and values take only letters, digits, underscores and dashes, up to ${maxTagLength} characters.`,
        );
      }
    }
    return { name, value: tagValue };
  });
}

export function idempotencyKeyOf(value: JsonValue | undefined) {
  const key = optionalText(value);
  if (key && key.length > maxIdempotencyKeyLength) {
    throw new Error(`The idempotency key takes at most ${maxIdempotencyKeyLength} characters.`);
  }
  return key;
}

function isLink(value: JsonValue): value is string {
  return typeof value === "string" && /^https?:\/\/\S+$/i.test(value.trim());
}

function attachmentItemsOf(value: JsonValue | undefined) {
  if (isBlank(value)) return [];
  const list = Array.isArray(value) ? value.filter((item) => !isBlank(item)) : [value as JsonValue];
  for (const item of list) {
    if (!isFileValue(item) && !isLink(item)) {
      throw new Error(
        "Attachments must be files from other nodes, such as a Drive download, or links to files. Pass one or a list.",
      );
    }
  }
  return list;
}

// Resend takes a file either as Base64 content or as a link it downloads itself.
export async function attachmentsOf(
  value: JsonValue | undefined,
  files: PluginFiles,
  limits: EngineLimits,
): Promise<JsonRecord[]> {
  const attachments: JsonRecord[] = [];
  let encodedBytes = 0;
  for (const item of attachmentItemsOf(value)) {
    if (isLink(item)) {
      attachments.push({ path: item.trim() });
      continue;
    }
    if (!isFileValue(item)) continue;
    if (item.size > limits.maxFileBytes) {
      throw new Error(
        `${item.name || "An attachment"} is larger than ${megabytesOf(limits.maxFileBytes)} MB, which is the largest file a node can use.`,
      );
    }
    const content = Buffer.from(await files.bytes(item, limits.maxFileBytes)).toString("base64");
    encodedBytes += content.length;
    if (encodedBytes > maxAttachmentBytes) {
      throw new Error(
        `The attachments are larger than ${megabytesOf(maxAttachmentBytes)} MB together, which is the most Resend takes in one email.`,
      );
    }
    attachments.push({
      filename: item.name || "attachment",
      content,
      ...(item.mimeType ? { content_type: item.mimeType } : {}),
    });
  }
  return attachments;
}

function pick(source: JsonRecord, ...names: string[]): JsonValue | undefined {
  for (const name of names) {
    if (!isBlank(source[name])) return source[name];
  }
  return undefined;
}

function templateOf(source: JsonRecord, label: string): JsonRecord | null {
  const given = source.template;
  const id = optionalText(isRecord(given) ? given.id : pick(source, "templateId", "template_id"));
  if (!id) return null;
  const variables = objectOf(
    isRecord(given) ? given.variables : pick(source, "templateVariables", "template_variables"),
    `Template variables of ${label}`,
  );
  return { id, ...(variables ? { variables } : {}) };
}

// Builds the body Resend expects from fields named the way the nodes show them. A batch item may
// also use Resend's own names, such as reply_to and scheduled_at.
export function emailBodyOf(source: JsonRecord, label: string): JsonRecord {
  const to = addressesOf(pick(source, "to"), `To of ${label}`);
  if (to.length === 0) throw new Error(`Enter at least one To address for ${label}.`);
  const template = templateOf(source, label);
  const html = isBlank(source.html) ? null : textOf(source.html ?? "");
  const text = isBlank(source.text) ? null : textOf(source.text ?? "");
  if (template && (html !== null || text !== null)) {
    throw new Error(
      `${label} has both a template and a message. Clear HTML and Plain text to send the template.`,
    );
  }
  if (!template && html === null && text === null) {
    throw new Error(`Enter the HTML or the plain text of ${label}.`);
  }
  const subject = optionalText(source.subject);
  if (!template && !subject) throw new Error(`Enter a subject for ${label}.`);
  const cc = addressesOf(pick(source, "cc"), `Cc of ${label}`);
  const bcc = addressesOf(pick(source, "bcc"), `Bcc of ${label}`);
  const replyTo = addressesOf(pick(source, "replyTo", "reply_to"), `Reply-To of ${label}`);
  const scheduledAt = optionalText(pick(source, "scheduledAt", "scheduled_at"));
  const tags = tagsOf(source.tags);
  const headers = objectOf(source.headers, `Headers of ${label}`);
  const topicId = optionalText(pick(source, "topicId", "topic_id"));
  return {
    from: senderOf(source.from),
    to,
    ...(subject ? { subject } : {}),
    ...(html !== null ? { html } : {}),
    ...(text !== null ? { text } : {}),
    ...(template ? { template } : {}),
    ...(cc.length > 0 ? { cc } : {}),
    ...(bcc.length > 0 ? { bcc } : {}),
    ...(replyTo.length > 0 ? { reply_to: replyTo } : {}),
    ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(headers ? { headers } : {}),
    ...(topicId ? { topic_id: topicId } : {}),
  };
}

export function batchOf(value: JsonValue | undefined, defaultFrom: JsonValue | undefined) {
  let parsed: JsonValue | undefined = value;
  if (typeof value === "string") {
    if (!value.trim()) throw new Error("Enter the emails to send.");
    try {
      parsed = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error(
        'Emails is not valid JSON. Use a list such as [{ "to": "ada@example.com", "subject": "Hi", "html": "<p>Hello</p>" }].',
      );
    }
  }
  const list = isRecord(parsed) ? [parsed] : parsed;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("Emails must be a list with at least one email.");
  }
  if (list.length > maxBatchEmails) {
    throw new Error(
      `Resend sends at most ${maxBatchEmails} emails in one batch. Split the list, for example with a Loop node.`,
    );
  }
  return list.map((item, index) => {
    const label = `email ${index + 1}`;
    if (!isRecord(item)) throw new Error(`${label} must be an object with to, subject and html.`);
    if (!isBlank(item.attachments)) {
      throw new Error(
        `${label} has attachments, which Resend does not take in a batch. Use Send Email for it.`,
      );
    }
    return emailBodyOf(
      { ...item, from: (isBlank(item.from) ? defaultFrom : item.from) ?? "" },
      label,
    );
  });
}

export function withoutEmpty(fields: Record<string, JsonValue | null>): JsonRecord {
  const kept: JsonRecord = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) kept[name] = value;
  }
  return kept;
}
