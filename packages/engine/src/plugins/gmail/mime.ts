import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";

export type Mailbox = { name: string; email: string };

export type MessageFormat = "text" | "html";

export type RawMessage = {
  to: Mailbox[];
  cc: Mailbox[];
  bcc: Mailbox[];
  replyTo: Mailbox[];
  subject: string;
  body: string;
  format: MessageFormat;
  inReplyTo?: string;
  references?: string;
};

const lineBreak = "\r\n";
const maxRecipients = 100;
const maxEncodedWordBytes = 45;
const emailPattern = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\.]+(?:\.[^\s@<>(),;:"[\]\\.]+)+$/;

function hasLineBreak(value: string) {
  return /[\r\n]/.test(value);
}

function isAscii(value: string) {
  return /^[\x20-\x7e]*$/.test(value);
}

function wrap(text: string, width: number) {
  const lines: string[] = [];
  for (let index = 0; index < text.length; index += width)
    lines.push(text.slice(index, index + width));
  return lines.join(lineBreak);
}

function encodedWordsOf(text: string) {
  const chunks: string[] = [];
  let current = "";
  for (const char of text) {
    if (Buffer.byteLength(current + char) > maxEncodedWordBytes) {
      chunks.push(current);
      current = "";
    }
    current += char;
  }
  if (current) chunks.push(current);
  return chunks
    .map((chunk) => `=?UTF-8?B?${Buffer.from(chunk).toString("base64")}?=`)
    .join(`${lineBreak} `);
}

function encodeText(text: string) {
  return isAscii(text) ? text : encodedWordsOf(text);
}

function encodePhrase(name: string) {
  if (!isAscii(name)) return encodedWordsOf(name);
  if (/^[\w ]+$/.test(name)) return name;
  return `"${name.replace(/[\\"]/g, "\\$&")}"`;
}

export function splitAddresses(text: string) {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let angle = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === "<") angle = true;
    else if (!quoted && char === ">") angle = false;
    if (!quoted && !angle && (char === "," || char === ";" || char === "\n")) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

export function decodeHeader(text: string) {
  const joined = text.replace(/(\?=)\s+(=\?)/g, "$1$2");
  return joined.replace(
    /=\?([^?\s]+)\?([bBqQ])\?([^?]*)\?=/g,
    (whole, charset: string, encoding: string, payload: string) => {
      try {
        const bytes =
          encoding.toLowerCase() === "b"
            ? Buffer.from(payload, "base64")
            : Buffer.from(
                payload
                  .replace(/_/g, " ")
                  .replace(/=([0-9a-fA-F]{2})/g, (_, hex: string) =>
                    String.fromCharCode(Number.parseInt(hex, 16)),
                  ),
                "latin1",
              );
        return new TextDecoder(charset as ConstructorParameters<typeof TextDecoder>[0]).decode(
          bytes,
        );
      } catch {
        return whole;
      }
    },
  );
}

export function parseMailbox(text: string): Mailbox {
  const trimmed = text.trim();
  const match = trimmed.match(/^(.*)<([^<>]+)>$/);
  const email = (match?.[2] ?? trimmed).trim();
  const name = (match?.[1] ?? "")
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .trim();
  if (hasLineBreak(name) || !emailPattern.test(email)) {
    throw new Error(`${trimmed || "An empty address"} is not an email address.`);
  }
  return { name, email };
}

export function mailboxesOfHeader(text: string | undefined): Mailbox[] {
  if (!text) return [];
  const found: Mailbox[] = [];
  for (const part of splitAddresses(decodeHeader(text))) {
    try {
      found.push(parseMailbox(part));
    } catch {
      continue;
    }
  }
  return found;
}

export function formatMailbox(mailbox: Mailbox) {
  return mailbox.name ? `${encodePhrase(mailbox.name)} <${mailbox.email}>` : mailbox.email;
}

export function mailboxesOf(value: JsonValue, label: string): Mailbox[] {
  const parts = Array.isArray(value)
    ? value.flatMap((item) => splitAddresses(textOf(item)))
    : splitAddresses(textOf(value));
  if (parts.length > maxRecipients) {
    throw new Error(
      `${label} has ${parts.length} addresses, and at most ${maxRecipients} are allowed.`,
    );
  }
  return parts.map(parseMailbox);
}

function headerValueOf(value: string, label: string) {
  if (hasLineBreak(value)) throw new Error(`${label} cannot contain line breaks.`);
  return value;
}

export function buildRawMessage(message: RawMessage) {
  const headers: string[] = [];
  const addresses = (name: string, mailboxes: Mailbox[]) => {
    if (mailboxes.length > 0) headers.push(`${name}: ${mailboxes.map(formatMailbox).join(", ")}`);
  };
  addresses("To", message.to);
  addresses("Cc", message.cc);
  addresses("Bcc", message.bcc);
  addresses("Reply-To", message.replyTo);
  headers.push(`Subject: ${encodeText(headerValueOf(message.subject, "The subject"))}`);
  if (message.inReplyTo)
    headers.push(`In-Reply-To: ${headerValueOf(message.inReplyTo, "In-Reply-To")}`);
  if (message.references)
    headers.push(`References: ${headerValueOf(message.references, "References")}`);
  headers.push(
    "MIME-Version: 1.0",
    `Content-Type: text/${message.format === "html" ? "html" : "plain"}; charset="UTF-8"`,
    "Content-Transfer-Encoding: base64",
  );
  const body = wrap(Buffer.from(message.body, "utf8").toString("base64"), 76);
  const raw = `${headers.join(lineBreak)}${lineBreak}${lineBreak}${body}`;
  return Buffer.from(raw, "utf8").toString("base64url");
}
