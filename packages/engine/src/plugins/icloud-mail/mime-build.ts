import type { Mailbox } from "../gmail/mime.ts";
import { utf8Bytes } from "./byte-reader.ts";
import { mailDate } from "./dates.ts";
import { htmlToText } from "./mime-parse.ts";

export type OutgoingAttachment = {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  contentId?: string | null;
  inline?: boolean;
};

export type OutgoingMessage = {
  from: Mailbox;
  to: Mailbox[];
  cc?: Mailbox[];
  bcc?: Mailbox[];
  replyTo?: Mailbox[];
  subject: string;
  text?: string | null;
  html?: string | null;
  attachments?: OutgoingAttachment[];
  inReplyTo?: string | null;
  references?: string | string[] | null;
  messageId?: string | null;
  date?: Date;
  includeBcc?: boolean;
};

export type BuiltMessage = { bytes: Uint8Array; messageId: string; recipients: string[] };

type Part = { headers: string[]; body: string };

const lineBreak = "\r\n";
const lineWidth = 76;
const headerWidth = 78;
const encodedWordBytes = 36;
const percentChunkLength = 56;
const maxIdLength = 250;
const maxAddressLength = 254;
const maxReferences = 20;
const messageIdPattern = /^<[\x21-\x3b\x3d\x3f-\x7e]+>$/;

function noLineBreaks(value: string, label: string) {
  if (/[\r\n]/.test(value)) throw new Error(`${label} cannot contain line breaks.`);
  return value;
}

function boundary() {
  return `=_chainos_${crypto.randomUUID().replace(/-/g, "")}`;
}

function wrap(text: string, width: number) {
  const lines: string[] = [];
  for (let index = 0; index < text.length; index += width)
    lines.push(text.slice(index, index + width));
  return lines.join(lineBreak);
}

function base64Of(bytes: Uint8Array) {
  return wrap(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64"),
    lineWidth,
  );
}

function hex(byte: number) {
  return `=${byte.toString(16).toUpperCase().padStart(2, "0")}`;
}

export function quotedPrintable(text: string) {
  const lines = text.replace(/\r\n|\r/g, "\n").split("\n");
  return lines
    .map((line) => {
      const bytes = utf8Bytes(line);
      const tokens: string[] = [];
      for (let index = 0; index < bytes.length; index++) {
        const byte = bytes[index] as number;
        const isLast = index === bytes.length - 1;
        const plain =
          (byte >= 33 && byte <= 126 && byte !== 61) || ((byte === 32 || byte === 9) && !isLast);
        tokens.push(plain ? String.fromCharCode(byte) : hex(byte));
      }
      const out: string[] = [];
      let current = "";
      for (const token of tokens) {
        if (current.length + token.length > lineWidth - 1) {
          out.push(`${current}=`);
          current = "";
        }
        current += token;
      }
      out.push(current);
      return out.join(lineBreak);
    })
    .join(lineBreak);
}

function textPart(subtype: "plain" | "html", content: string): Part {
  return {
    headers: [
      `Content-Type: text/${subtype}; charset="UTF-8"`,
      "Content-Transfer-Encoding: quoted-printable",
    ],
    body: quotedPrintable(content),
  };
}

function isAscii(value: string) {
  return /^[\x20-\x7e]*$/.test(value);
}

function encodedWords(text: string) {
  const chunks: string[] = [];
  let current = "";
  for (const char of text) {
    if (current && Buffer.byteLength(current + char) > encodedWordBytes) {
      chunks.push(current);
      current = "";
    }
    current += char;
  }
  if (current) chunks.push(current);
  return chunks.map((chunk) => `=?UTF-8?B?${Buffer.from(chunk, "utf8").toString("base64")}?=`);
}

// Each group starts on a new line and the words in it are folded at the single spaces between them,
// which unfolding turns back into the same spaces.
function foldedHeader(name: string, groups: string[][]) {
  const lines: string[] = [];
  let line = `${name}:`;
  let hasWord = false;
  for (const [groupIndex, words] of groups.entries()) {
    for (const [wordIndex, word] of words.entries()) {
      const startsGroup = groupIndex > 0 && wordIndex === 0;
      if (startsGroup || (word && hasWord && line.length + 1 + word.length > headerWidth)) {
        lines.push(line);
        line = "";
      }
      line += ` ${word}`;
      hasWord = true;
    }
  }
  lines.push(line);
  return lines.join(lineBreak);
}

function textWords(text: string) {
  if (!isAscii(text)) return encodedWords(text);
  return text
    .split(" ")
    .flatMap((word) => (word.length > headerWidth - 2 ? encodedWords(word) : [word]));
}

function phraseWords(name: string) {
  const words = name.split(" ");
  if (!isAscii(name) || words.some((word) => word.length > headerWidth - 4)) {
    return encodedWords(name);
  }
  if (/^[\w ]+$/.test(name)) return words;
  return `"${name.replace(/[\\"]/g, "\\$&")}"`.split(" ");
}

function checkedAddress(email: string) {
  if (email.length > maxAddressLength || /[\s<>\p{Cc}]/u.test(email)) {
    throw new Error(`${email.slice(0, 80)} is not an email address.`);
  }
  return email;
}

function mailboxWords(mailbox: Mailbox) {
  const email = checkedAddress(mailbox.email.trim());
  const name = mailbox.name.trim();
  return name ? [...phraseWords(name), `<${email}>`] : [email];
}

function paramHeader(start: string, params: string[]) {
  const single = [start, ...params].join("; ");
  if (single.length <= headerWidth && !single.includes(lineBreak)) return single;
  return [start, ...params].join(`;${lineBreak} `);
}

function quotedParam(value: string) {
  return `"${value.replace(/[\\"]/g, "\\$&")}"`;
}

function percentUnits(name: string) {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) =>
    hex(char.charCodeAt(0)).replace("=", "%"),
  );
  const units: string[] = [];
  for (let index = 0; index < encoded.length; index++) {
    const step = encoded[index] === "%" ? 3 : 1;
    units.push(encoded.slice(index, index + step));
    index += step - 1;
  }
  return units;
}

function percentChunks(name: string) {
  const chunks: string[] = [];
  let current = "";
  for (const unit of percentUnits(name)) {
    if (current.length + unit.length > percentChunkLength) {
      chunks.push(current);
      current = "";
    }
    current += unit;
  }
  chunks.push(current);
  return chunks;
}

function fitsOneLine(param: string) {
  return param.length <= headerWidth - 2;
}

// Long or non-ASCII filenames use RFC 2231 continuations, and the older name parameter carries
// encoded words folded inside its quotes, which is what mail clients read there.
function filenameParam(name: string) {
  const plain = `filename=${quotedParam(name)}`;
  if (isAscii(name) && fitsOneLine(plain)) return plain;
  const chunks = percentChunks(name);
  if (chunks.length === 1) return `filename*=UTF-8''${chunks[0]}`;
  return chunks
    .map((chunk, index) => `filename*${index}*=${index === 0 ? "UTF-8''" : ""}${chunk}`)
    .join(`;${lineBreak} `);
}

function nameParam(name: string) {
  const plain = `name=${quotedParam(name)}`;
  if (isAscii(name) && fitsOneLine(plain)) return plain;
  return `name="${encodedWords(name).join(`${lineBreak} `)}"`;
}

function attachmentPart(attachment: OutgoingAttachment): Part {
  const name = attachment.filename.replace(/[\r\n"\\/]/g, "_").trim() || "attachment";
  const mimeType = /^[\w.+-]+\/[\w.+-]+$/.test(attachment.mimeType)
    ? attachment.mimeType.toLowerCase()
    : "application/octet-stream";
  const contentId = attachment.contentId?.replace(/[<>\s]/g, "") || null;
  if (contentId && contentId.length > maxIdLength) {
    throw new Error(`The content ID of ${name} is longer than ${maxIdLength} characters.`);
  }
  const inline = !!attachment.inline && contentId !== null;
  return {
    headers: [
      paramHeader(`Content-Type: ${mimeType}`, [nameParam(name)]),
      paramHeader(`Content-Disposition: ${inline ? "inline" : "attachment"}`, [
        filenameParam(name),
      ]),
      "Content-Transfer-Encoding: base64",
      ...(contentId ? [`Content-ID: <${contentId}>`] : []),
    ],
    body: base64Of(attachment.bytes),
  };
}

function multipart(subtype: string, parts: Part[], extra: string[] = []): Part {
  const marker = boundary();
  const body = parts
    .map(
      (part) =>
        `--${marker}${lineBreak}${part.headers.join(lineBreak)}${lineBreak}${lineBreak}${part.body}`,
    )
    .join(lineBreak);
  return {
    headers: [
      paramHeader(`Content-Type: multipart/${subtype}`, [`boundary="${marker}"`, ...extra]),
    ],
    body: `${body}${lineBreak}--${marker}--`,
  };
}

function bodyOf(message: OutgoingMessage): Part {
  const html = message.html?.trim() ? message.html : null;
  const text = message.text ?? (html ? htmlToText(html) : "");
  const attachments = message.attachments ?? [];
  const inline = html ? attachments.filter((item) => item.inline && item.contentId) : [];
  const regular = attachments.filter((item) => !inline.includes(item));
  let content = html
    ? multipart("alternative", [textPart("plain", text), textPart("html", html)])
    : textPart("plain", text);
  if (inline.length > 0) {
    content = multipart(
      "related",
      [content, ...inline.map(attachmentPart)],
      ['type="multipart/alternative"'],
    );
  }
  if (regular.length > 0) content = multipart("mixed", [content, ...regular.map(attachmentPart)]);
  return content;
}

function addressHeader(name: string, mailboxes: Mailbox[] | undefined) {
  if (!mailboxes || mailboxes.length === 0) return [];
  const groups = mailboxes.map((mailbox, index) => {
    const words = mailboxWords(mailbox);
    if (index === mailboxes.length - 1) return words;
    return [...words.slice(0, -1), `${words[words.length - 1]},`];
  });
  return [foldedHeader(name, groups)];
}

function threadIdOf(value: string) {
  const trimmed = value.trim();
  return trimmed.length <= maxIdLength && messageIdPattern.test(trimmed) ? trimmed : null;
}

function ownIdOf(value: string) {
  const trimmed = noLineBreaks(value, "The message ID").trim();
  const id = threadIdOf(trimmed.startsWith("<") ? trimmed : `<${trimmed}>`);
  if (!id) throw new Error(`${trimmed.slice(0, 80)} is not a valid message ID.`);
  return id;
}

// IDs taken from received mail are kept only when they are well-formed, so a reply never carries
// 8-bit bytes or a raw value from the original into its own headers.
function threadIdsOf(references: string | string[] | null | undefined) {
  const values = Array.isArray(references) ? references : [references ?? ""];
  const ids = [
    ...new Set(
      values.flatMap((value) => value.split(/\s+/)).flatMap((token) => threadIdOf(token) ?? []),
    ),
  ];
  return ids.length > maxReferences
    ? [ids[0] as string, ...ids.slice(ids.length - (maxReferences - 1))]
    : ids;
}

export function buildMessage(message: OutgoingMessage): BuiltMessage {
  const domain = message.from.email.split("@")[1] || "icloud.com";
  const messageId = message.messageId
    ? ownIdOf(message.messageId)
    : `<${crypto.randomUUID()}@${domain}>`;
  const inReplyTo = message.inReplyTo ? threadIdOf(message.inReplyTo) : null;
  const references = threadIdsOf(message.references);
  const headers = [
    `Date: ${mailDate(message.date ?? new Date())}`,
    `Message-ID: ${messageId}`,
    ...addressHeader("From", [message.from]),
    ...addressHeader("To", message.to),
    ...addressHeader("Cc", message.cc),
    ...(message.includeBcc ? addressHeader("Bcc", message.bcc) : []),
    ...addressHeader("Reply-To", message.replyTo),
    foldedHeader("Subject", [textWords(noLineBreaks(message.subject, "The subject"))]),
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`] : []),
    ...(references.length > 0 ? [foldedHeader("References", [references])] : []),
    "MIME-Version: 1.0",
  ];
  const body = bodyOf(message);
  const raw = `${[...headers, ...body.headers].join(lineBreak)}${lineBreak}${lineBreak}${body.body}${lineBreak}`;
  const recipients = [
    ...new Set(
      [...message.to, ...(message.cc ?? []), ...(message.bcc ?? [])].map(
        (mailbox) => mailbox.email,
      ),
    ),
  ];
  return { bytes: utf8Bytes(raw), messageId, recipients };
}
