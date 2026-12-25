import { parseMailDate } from "./dates.ts";

export type HeaderField = { name: string; value: string };

export type ParsedAddress = { name: string; address: string };

export type ParsedAttachment = {
  filename: string;
  mimeType: string;
  size: number;
  contentId: string | null;
  inline: boolean;
  bytes: Uint8Array;
};

export type ParsedMessage = {
  headers: HeaderField[];
  subject: string;
  from: ParsedAddress[];
  to: ParsedAddress[];
  cc: ParsedAddress[];
  bcc: ParsedAddress[];
  replyTo: ParsedAddress[];
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  date: string | null;
  dateRaw: string | null;
  text: string;
  html: string;
  snippet: string;
  attachments: ParsedAttachment[];
};

type ParamValue = { value: string; params: Record<string, string> };

type Found = { text: string[]; html: string[]; attachments: ParsedAttachment[]; parts: number };

const maxDepth = 20;
const maxParts = 1000;
const snippetLength = 200;
const maxHtmlChars = 2 * 1024 * 1024;
const maxBoundaryLength = 200;
const utf8Strict = new TextDecoder("utf-8", { fatal: true });
const windows1252 = new TextDecoder("windows-1252");

const extensions: Record<string, string> = {
  "text/plain": "txt",
  "text/html": "html",
  "text/calendar": "ics",
  "text/csv": "csv",
  "message/rfc822": "eml",
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
};

function latin1Of(bytes: Uint8Array) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
}

function bytesOfLatin1(text: string) {
  return new Uint8Array(Buffer.from(text, "latin1"));
}

function decoderFor(charset: string) {
  try {
    return new TextDecoder(charset as ConstructorParameters<typeof TextDecoder>[0]);
  } catch {
    return null;
  }
}

export function decodeBytes(bytes: Uint8Array, charset?: string | null) {
  const label = charset?.trim().toLowerCase().replace(/^"|"$/g, "") ?? "";
  const isAscii = !label || label === "us-ascii" || label === "ascii";
  const declared = isAscii ? null : decoderFor(label);
  if (declared) return declared.decode(bytes);
  try {
    return utf8Strict.decode(bytes);
  } catch {
    return windows1252.decode(bytes);
  }
}

function headerText(block: string) {
  try {
    return utf8Strict.decode(bytesOfLatin1(block));
  } catch {
    return block;
  }
}

function qDecode(text: string) {
  return text
    .replace(/_/g, " ")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
}

const encodedWord = /=\?([^?\s]+)\?([bBqQ])\?([^?]*)\?=/g;

function withoutControls(value: string) {
  return value.replace(/[^\P{Cc}\t]+/gu, " ");
}

// Adjacent encoded words in the same charset are joined as bytes first, because many senders split a
// multi-byte character across two words.
export function decodeEncodedWords(value: string) {
  const pieces: { charset: string | null; bytes: string }[] = [];
  let last = 0;
  for (const match of value.matchAll(encodedWord)) {
    const between = value.slice(last, match.index);
    const tail = pieces[pieces.length - 1];
    const adjacent = !!tail?.charset && /^\s*$/.test(between);
    if (!adjacent && between) pieces.push({ charset: null, bytes: between });
    const charset = (match[1] as string).split("*")[0]?.toLowerCase() || "utf-8";
    const payload = match[3] as string;
    const bytes =
      (match[2] as string).toLowerCase() === "b"
        ? latin1Of(Buffer.from(payload, "base64"))
        : qDecode(payload);
    const target = pieces[pieces.length - 1];
    if (adjacent && target?.charset === charset) target.bytes += bytes;
    else pieces.push({ charset, bytes });
    last = (match.index ?? 0) + match[0].length;
  }
  if (last === 0) return withoutControls(value);
  if (last < value.length) pieces.push({ charset: null, bytes: value.slice(last) });
  return withoutControls(
    pieces
      .map((piece) =>
        piece.charset ? decodeBytes(bytesOfLatin1(piece.bytes), piece.charset) : piece.bytes,
      )
      .join(""),
  );
}

function splitHead(text: string) {
  if (text.startsWith("\r\n")) return { head: "", body: text.slice(2) };
  if (text.startsWith("\n")) return { head: "", body: text.slice(1) };
  const crlf = text.indexOf("\r\n\r\n");
  const lf = text.indexOf("\n\n");
  if (crlf < 0 && lf < 0) return { head: text, body: "" };
  if (lf >= 0 && (crlf < 0 || lf < crlf))
    return { head: text.slice(0, lf), body: text.slice(lf + 2) };
  return { head: text.slice(0, crlf), body: text.slice(crlf + 4) };
}

function parseHeaderBlock(block: string): HeaderField[] {
  const fields: HeaderField[] = [];
  for (const line of headerText(block).split(/\r?\n/)) {
    const previous = fields[fields.length - 1];
    if (/^[ \t]/.test(line)) {
      if (previous) previous.value += line;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim();
    if (!name || /\s/.test(name)) continue;
    fields.push({ name, value: line.slice(colon + 1) });
  }
  return fields.map((field) => ({
    name: field.name,
    value: withoutControls(field.value).trim(),
  }));
}

export function headerOf(headers: HeaderField[], name: string) {
  const lower = name.toLowerCase();
  return headers.find((field) => field.name.toLowerCase() === lower)?.value ?? null;
}

export function parseHeaders(raw: Uint8Array): HeaderField[] {
  return parseHeaderBlock(splitHead(latin1Of(raw)).head);
}

function splitOutside(text: string, separator: string) {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index] as string;
    if (char === "\\" && quoted) {
      current += char + (text[index + 1] ?? "");
      index++;
      continue;
    }
    if (char === '"') quoted = !quoted;
    if (char === separator && !quoted) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function unquote(value: string) {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  return trimmed;
}

function percentDecode(value: string) {
  return value.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

// RFC 2231 lets a parameter be split into numbered pieces and carry its own charset.
export function parseParamHeader(header: string | null): ParamValue {
  if (!header) return { value: "", params: {} };
  const [first = "", ...rest] = splitOutside(header, ";");
  const params: Record<string, string> = {};
  const extended = new Map<string, { index: number; encoded: boolean; value: string }[]>();
  for (const piece of rest) {
    const equals = piece.indexOf("=");
    if (equals <= 0) continue;
    const key = piece.slice(0, equals).trim().toLowerCase();
    const value = unquote(piece.slice(equals + 1));
    const match = key.match(/^([^*]+)\*(?:(\d+)\*?)?$/);
    if (!match) {
      params[key] = value;
      continue;
    }
    const base = match[1] as string;
    const list = extended.get(base) ?? [];
    list.push({ index: Number(match[2] ?? 0), encoded: key.endsWith("*"), value });
    extended.set(base, list);
  }
  for (const [base, pieces] of extended) {
    pieces.sort((left, right) => left.index - right.index);
    let charset = "utf-8";
    let bytes = "";
    for (const [position, piece] of pieces.entries()) {
      let value = piece.value;
      if (piece.encoded && position === 0) {
        const parts = value.split("'");
        if (parts.length >= 3) {
          charset = parts[0] || "utf-8";
          value = parts.slice(2).join("'");
        }
      }
      bytes += piece.encoded ? percentDecode(value) : latin1Of(new TextEncoder().encode(value));
    }
    params[base] = decodeBytes(bytesOfLatin1(bytes), charset);
  }
  return { value: first.trim().toLowerCase(), params };
}

function stripComments(text: string) {
  let out = "";
  let comment = "";
  let depth = 0;
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index] as string;
    if (char === "\\" && (quoted || depth > 0)) {
      const next = text[index + 1] ?? "";
      if (depth > 0) comment += next;
      else out += char + next;
      index++;
      continue;
    }
    if (!quoted && char === "(") {
      depth++;
      if (depth === 1) continue;
    }
    if (!quoted && char === ")" && depth > 0) {
      depth--;
      if (depth === 0) continue;
    }
    if (depth > 0) {
      comment += char;
      continue;
    }
    if (char === '"') quoted = !quoted;
    out += char;
  }
  return { out, comment: comment.trim() };
}

function addressPieces(value: string) {
  const pieces: string[] = [];
  let current = "";
  let quoted = false;
  let angle = false;
  let depth = 0;
  for (let index = 0; index < value.length; index++) {
    const char = value[index] as string;
    if (char === "\\" && (quoted || depth > 0)) {
      current += char + (value[index + 1] ?? "");
      index++;
      continue;
    }
    if (!quoted && char === "(") depth++;
    else if (!quoted && char === ")" && depth > 0) depth--;
    else if (depth === 0 && char === '"') quoted = !quoted;
    else if (depth === 0 && !quoted && char === "<") angle = true;
    else if (depth === 0 && !quoted && char === ">") angle = false;
    const free = depth === 0 && !quoted && !angle;
    if (free && (char === "," || char === ";")) {
      pieces.push(current);
      current = "";
      continue;
    }
    if (free && char === ":") {
      current = "";
      continue;
    }
    current += char;
  }
  pieces.push(current);
  return pieces;
}

export function parseAddressList(value: string | null): ParsedAddress[] {
  if (!value) return [];
  const found: ParsedAddress[] = [];
  for (const piece of addressPieces(value)) {
    const { out, comment } = stripComments(piece);
    const angle = out.match(/^(.*)<([^<>]*)>\s*$/s);
    const address = (angle ? (angle[2] as string).replace(/^@[^:]*:/, "") : out).trim();
    if (!address) continue;
    const rawName = angle ? unquote(angle[1] as string) : comment;
    found.push({ name: decodeEncodedWords(rawName).trim(), address });
  }
  return found;
}

function messageIdsOf(value: string | null) {
  return value ? [...value.matchAll(/<[^<>\s]+>/g)].map((match) => match[0]) : [];
}

function isBlank(char: string | undefined) {
  return char === " " || char === "\t";
}

function withoutTrailingBlanks(text: string) {
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] as string;
    const hasReturn = index < lines.length - 1 && line.endsWith("\r");
    const end = hasReturn ? line.length - 1 : line.length;
    let cut = end;
    while (cut > 0 && isBlank(line[cut - 1])) cut--;
    if (cut < end) lines[index] = `${line.slice(0, cut)}${hasReturn ? "\r" : ""}`;
  }
  return lines.join("\n");
}

function decodeTransfer(body: string, encoding: string) {
  if (encoding === "base64") {
    return new Uint8Array(Buffer.from(body.replace(/[^A-Za-z0-9+/]/g, ""), "base64"));
  }
  if (encoding === "quoted-printable") {
    const decoded = withoutTrailingBlanks(body)
      .replace(/=\r?\n/g, "")
      .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      );
    return bytesOfLatin1(decoded);
  }
  return bytesOfLatin1(body);
}

const delimiterEnd = /--|[ \t]*(\r?\n|$)/y;

function splitMultipart(body: string, boundary: string) {
  const delimiter = `--${boundary}`;
  const starts: number[] = [];
  let closeAt = -1;
  let from = 0;
  while (closeAt < 0) {
    const index = body.indexOf(delimiter, from);
    if (index < 0) break;
    from = index + delimiter.length;
    if (index > 0 && body[index - 1] !== "\n") continue;
    delimiterEnd.lastIndex = from;
    if (!delimiterEnd.test(body)) continue;
    if (body.startsWith("--", from)) {
      closeAt = index;
      break;
    }
    const lineEnd = body.indexOf("\n", from);
    starts.push(index);
    from = lineEnd < 0 ? body.length : lineEnd + 1;
    starts.push(from);
  }
  const parts: string[] = [];
  for (let index = 1; index < starts.length; index += 2) {
    const begin = starts[index] as number;
    const next = starts[index + 1] ?? (closeAt >= 0 ? closeAt : body.length);
    let end = next;
    if (end > begin && body[end - 1] === "\n") end--;
    if (end > begin && body[end - 1] === "\r") end--;
    parts.push(body.slice(begin, Math.max(begin, end)));
  }
  return parts;
}

function fallbackName(mimeType: string, index: number) {
  return `attachment-${index}.${extensions[mimeType] ?? "bin"}`;
}

function walk(part: string, depth: number, found: Found, defaultType: string) {
  if (found.parts >= maxParts) return;
  found.parts++;
  const { head, body } = splitHead(part);
  const headers = parseHeaderBlock(head);
  const contentType = parseParamHeader(headerOf(headers, "content-type"));
  const declaredType = /^[\w.+-]+\/[\w.+-]+$/.test(contentType.value)
    ? contentType.value
    : defaultType;
  const boundary = contentType.params.boundary;
  const isMultipart =
    declaredType.startsWith("multipart/") && !!boundary && boundary.length <= maxBoundaryLength;
  if (isMultipart && boundary && depth < maxDepth) {
    const children = splitMultipart(body, boundary);
    if (children.length > 0) {
      const childType = declaredType === "multipart/digest" ? "message/rfc822" : "text/plain";
      for (const child of children) walk(child, depth + 1, found, childType);
      return;
    }
  }
  const mimeType = declaredType.startsWith("multipart/") ? "text/plain" : declaredType;
  const encoding = (headerOf(headers, "content-transfer-encoding") ?? "").trim().toLowerCase();
  const bytes = decodeTransfer(body, encoding);
  const disposition = parseParamHeader(headerOf(headers, "content-disposition"));
  const filename = decodeEncodedWords(
    disposition.params.filename ?? contentType.params.name ?? "",
  ).trim();
  const isBody =
    (mimeType === "text/plain" || mimeType === "text/html") &&
    disposition.value !== "attachment" &&
    !filename;
  if (isBody) {
    const text = decodeBytes(bytes, contentType.params.charset);
    (mimeType === "text/html" ? found.html : found.text).push(text);
    return;
  }
  const contentId = headerOf(headers, "content-id")?.replace(/^<|>$/g, "").trim() || null;
  found.attachments.push({
    filename:
      filename.replace(/[\\/]/g, "_") || fallbackName(mimeType, found.attachments.length + 1),
    mimeType,
    size: bytes.length,
    contentId,
    inline: disposition.value === "inline" || (!disposition.value && contentId !== null),
    bytes,
  });
}

const entities: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function withoutComments(html: string) {
  let out = "";
  let from = 0;
  for (;;) {
    const start = html.indexOf("<!--", from);
    if (start < 0) return out + html.slice(from);
    out += html.slice(from, start);
    const end = html.indexOf("-->", start + 4);
    if (end < 0) return out;
    from = end + 3;
  }
}

// A block without its closing tag is left for the tag stripper, and a name whose closing tag was not
// found once is never searched for again, so every character is scanned a bounded number of times.
function withoutHiddenBlocks(html: string) {
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const opening = /<(head|style|script|title)\b/g;
  const unclosed = new Set<string>();
  let out = "";
  let from = 0;
  for (const match of lower.matchAll(opening)) {
    const start = match.index ?? 0;
    const name = match[1] as string;
    if (start < from || unclosed.has(name)) continue;
    const close = lower.indexOf(`</${name}`, start + match[0].length);
    const end = close < 0 ? -1 : lower.indexOf(">", close);
    if (end < 0) {
      unclosed.add(name);
      continue;
    }
    out += html.slice(from, start);
    from = end + 1;
  }
  return out + html.slice(from);
}

export function htmlToText(html: string) {
  return withoutHiddenBlocks(withoutComments(html.slice(0, maxHtmlChars)))
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)\s*>/gi, "\n")
    .replace(/<[^<>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
      if (entity.startsWith("#")) {
        const code =
          entity[1]?.toLowerCase() === "x"
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      const name = entity.toLowerCase();
      return Object.hasOwn(entities, name) ? (entities[name] ?? whole) : whole;
    })
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function snippetOf(text: string, html: string) {
  const source = text.trim() ? text : htmlToText(html);
  const collapsed = source.replace(/\s+/g, " ").trim();
  return collapsed.length > snippetLength
    ? `${collapsed.slice(0, snippetLength).trimEnd()}…`
    : collapsed;
}

export function parseMessage(raw: Uint8Array): ParsedMessage {
  const source = latin1Of(raw);
  const headers = parseHeaderBlock(splitHead(source).head);
  const found: Found = { text: [], html: [], attachments: [], parts: 0 };
  try {
    walk(source, 0, found, "text/plain");
  } catch {
    found.text.push(decodeBytes(bytesOfLatin1(splitHead(source).body)));
  }
  const text = found.text.join("\n");
  const html = found.html.join("\n");
  const dateRaw = headerOf(headers, "date");
  return {
    headers,
    subject: decodeEncodedWords(headerOf(headers, "subject") ?? ""),
    from: parseAddressList(headerOf(headers, "from")),
    to: parseAddressList(headerOf(headers, "to")),
    cc: parseAddressList(headerOf(headers, "cc")),
    bcc: parseAddressList(headerOf(headers, "bcc")),
    replyTo: parseAddressList(headerOf(headers, "reply-to")),
    messageId: messageIdsOf(headerOf(headers, "message-id"))[0] ?? headerOf(headers, "message-id"),
    inReplyTo:
      messageIdsOf(headerOf(headers, "in-reply-to"))[0] ?? headerOf(headers, "in-reply-to"),
    references: messageIdsOf(headerOf(headers, "references")),
    date: dateRaw ? parseMailDate(dateRaw) : null,
    dateRaw,
    text,
    html,
    snippet: snippetOf(text, html),
    attachments: found.attachments,
  };
}

export function formatAddress(address: ParsedAddress) {
  if (!address.name) return address.address;
  const name = /^[\w .'-]+$/.test(address.name)
    ? address.name
    : `"${address.name.replace(/[\\"]/g, "\\$&")}"`;
  return `${name} <${address.address}>`;
}
