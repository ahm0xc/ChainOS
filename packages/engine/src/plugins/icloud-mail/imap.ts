import type { PluginNet, PluginSocket } from "../contract.ts";
import { createByteReader, utf8Bytes } from "./byte-reader.ts";
import { imapDate, imapDateTime, parseInternalDate } from "./dates.ts";
import type { CommandPart, ImapResponse, ImapValue } from "./imap-wire.ts";
import {
  astring,
  bytesOfValue,
  compressUids,
  expandUidSet,
  isQuotable,
  listOfValue,
  numberOfValue,
  parseResponse,
  quoted,
  readRawResponse,
  textOfValue,
} from "./imap-wire.ts";
import { decodeMailboxName, encodeMailboxName } from "./utf7.ts";

export type ImapCredentials = { email: string; password: string; user?: string | null };

export type ImapOptions = {
  host?: string;
  port?: number;
  timeoutMs?: number;
  maxResponseBytes?: number;
};

export type ImapCommandError = Error & {
  imapStatus: "NO" | "BAD";
  imapCode: string | null;
  serverText: string;
};

export type SpecialUse = "inbox" | "sent" | "trash" | "drafts" | "junk" | "archive";

export type ImapMailbox = {
  name: string;
  delimiter: string | null;
  flags: string[];
  specialUse: SpecialUse | null;
  selectable: boolean;
};

export type MailboxInfo = {
  name: string;
  exists: number;
  uidValidity: number;
  uidNext: number | null;
  flags: string[];
  permanentFlags: string[];
  readOnly: boolean;
};

export type MailboxStatus = {
  name: string;
  messages: number | null;
  unseen: number | null;
  uidValidity: number;
  uidNext: number;
};

export type SearchQuery = {
  since?: string | Date;
  before?: string | Date;
  from?: string;
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
  text?: string;
  messageId?: string;
  seen?: boolean;
  flagged?: boolean;
  answered?: boolean;
  uids?: string;
  larger?: number;
  smaller?: number;
};

export type FetchOptions = {
  body?: "none" | "headers" | "full";
  maxMessageBytes?: number;
  maxHeaderBytes?: number;
  batchSize?: number;
};

export type FetchedBody = { raw: Uint8Array; truncated: boolean };

export type FetchedMessage = {
  uid: number;
  flags: string[];
  internalDate: string | null;
  size: number;
  raw: Uint8Array | null;
  truncated: boolean;
};

export type UidMapping = { from: number; to: number };

export type MoveResult = { uidValidity: number | null; uids: UidMapping[]; expunged: boolean };

export type AppendResult = { uidValidity: number; uid: number } | null;

export type CommandResult = { untagged: ImapResponse[]; code: ImapValue[] | null; text: string };

export type ImapClient = {
  capabilities: () => Set<string>;
  hasCapability: (name: string) => boolean;
  user: () => string | null;
  isClosed: () => boolean;
  greet: () => Promise<void>;
  run: (parts: CommandPart[], options?: { maxBytes?: number }) => Promise<CommandResult>;
  login: (user: string, password: string) => Promise<void>;
  listMailboxes: () => Promise<ImapMailbox[]>;
  select: (mailbox: string, options?: { readOnly?: boolean }) => Promise<MailboxInfo>;
  status: (mailbox: string) => Promise<MailboxStatus>;
  search: (mailbox: string, query: SearchQuery) => Promise<number[]>;
  fetch: (mailbox: string, uids: number[], options?: FetchOptions) => Promise<FetchedMessage[]>;
  fetchBody: (mailbox: string, uid: number, maxBytes: number) => Promise<FetchedBody | null>;
  addFlags: (mailbox: string, uids: number[], flags: string[]) => Promise<void>;
  removeFlags: (mailbox: string, uids: number[], flags: string[]) => Promise<void>;
  move: (mailbox: string, uids: number[], destination: string) => Promise<MoveResult>;
  expunge: (mailbox: string, uids: number[]) => Promise<void>;
  append: (
    mailbox: string,
    message: Uint8Array,
    options?: { flags?: string[]; date?: Date },
  ) => Promise<AppendResult>;
  logout: () => Promise<void>;
  close: () => void;
};

export const imapHost = "imap.mail.me.com";
export const imapPort = 993;
export const reinstallHint =
  "Create a new app-specific password at account.apple.com, then add the plugin again with it.";

const defaultTimeoutMs = 60_000;
const smallReplyBytes = 256 * 1024;
const defaultCommandBytes = 16 * 1024 * 1024;
const defaultMaxMessageBytes = 25 * 1024 * 1024;
const defaultBatchSize = 25;
const fullBatchBytes = 32 * 1024 * 1024;
const headerAllowanceBytes = 256 * 1024;
const nonSyncLiteralMaxBytes = 4096;
const closedMessage = "iCloud Mail closed the connection.";
const appleMailDomains = new Set(["icloud.com", "me.com", "mac.com"]);
const authFailureCodes = new Set(["AUTHENTICATIONFAILED", "AUTHORIZATIONFAILED", "EXPIRED"]);
const knownLoginCodes = new Set([
  ...authFailureCodes,
  "UNAVAILABLE",
  "PRIVACYREQUIRED",
  "CONTACTADMIN",
  "LIMIT",
  "INUSE",
  "SERVERBUG",
  "ALERT",
]);
const workingLogins = new Map<string, string>();
const flagPattern = /^\\?[^\s()[\]{}%*"\\]+$/;

const specialUseAttributes: Record<string, SpecialUse> = {
  "\\SENT": "sent",
  "\\TRASH": "trash",
  "\\DRAFTS": "drafts",
  "\\JUNK": "junk",
  "\\ARCHIVE": "archive",
};

const specialUseNames: Record<string, SpecialUse> = {
  "sent messages": "sent",
  sent: "sent",
  "sent items": "sent",
  "deleted messages": "trash",
  trash: "trash",
  "deleted items": "trash",
  drafts: "drafts",
  junk: "junk",
  spam: "junk",
  "junk e-mail": "junk",
  archive: "archive",
};

function commandError(
  status: "NO" | "BAD",
  code: ImapValue[] | null,
  text: string,
  context: string,
): ImapCommandError {
  const codeName = code && code.length > 0 ? textOfValue(code[0]).toUpperCase() : null;
  const detail = text || (codeName ?? status);
  return Object.assign(new Error(`${context}: ${detail}`), {
    imapStatus: status,
    imapCode: codeName,
    serverText: text,
  });
}

// Some servers echo the rejected sign-in back in their reply, so only a known response code is shown.
function quietCommandError(
  status: "NO" | "BAD",
  code: ImapValue[] | null,
  context: string,
): ImapCommandError {
  const codeName = code && code.length > 0 ? textOfValue(code[0]).toUpperCase() : null;
  const shown = codeName && knownLoginCodes.has(codeName) ? ` ${codeName}` : "";
  return Object.assign(new Error(`${context} (${status}${shown}).`), {
    imapStatus: status,
    imapCode: codeName,
    serverText: "",
  });
}

export function isImapCommandError(error: unknown): error is ImapCommandError {
  return error instanceof Error && "imapStatus" in error;
}

export function isAuthFailure(error: unknown) {
  if (!isImapCommandError(error) || error.imapStatus !== "NO") return false;
  return error.imapCode === null || authFailureCodes.has(error.imapCode);
}

export function authFailureMessage(email: string) {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  const addressHint =
    domain && !appleMailDomains.has(domain)
      ? " iCloud Mail signs in with your iCloud Mail address (ending in @icloud.com, @me.com or @mac.com)."
      : "";
  return `iCloud Mail did not accept the email address or app-specific password.${addressHint} ${reinstallHint}`;
}

function normalizeMailbox(name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("A mailbox name is required.");
  return trimmed.toUpperCase() === "INBOX" ? "INBOX" : trimmed;
}

function mailboxArgument(name: string) {
  return astring(encodeMailboxName(normalizeMailbox(name)));
}

function validUids(uids: number[]) {
  return [...new Set(uids)]
    .filter((uid) => Number.isSafeInteger(uid) && uid > 0 && uid <= 0xffffffff)
    .sort((left, right) => left - right);
}

function flagList(flags: string[]) {
  for (const flag of flags) {
    if (!flagPattern.test(flag)) throw new Error(`${flag} is not a valid IMAP flag.`);
  }
  return `(${flags.join(" ")})`;
}

function codeNamed(code: ImapValue[] | null, name: string) {
  return code && textOfValue(code[0]).toUpperCase() === name ? code : null;
}

function codeOf(response: ImapResponse, name: string) {
  if (response.kind !== "status" && response.kind !== "tagged") return null;
  return codeNamed(response.code, name);
}

function capabilitiesOfList(values: ImapValue[]) {
  return new Set(values.slice(1).map((value) => textOfValue(value).toUpperCase()));
}

function specialUseOf(name: string, flags: string[]): SpecialUse | null {
  if (name === "INBOX") return "inbox";
  for (const flag of flags) {
    const use = specialUseAttributes[flag.toUpperCase()];
    if (use) return use;
  }
  return null;
}

function mailboxOfList(values: ImapValue[]): ImapMailbox | null {
  const flags = listOfValue(values[1]).map((flag) => textOfValue(flag));
  const delimiterValue = values[2];
  const delimiter = delimiterValue === null ? null : textOfValue(delimiterValue) || null;
  const rawName = textOfValue(values[3]);
  if (!rawName) return null;
  const name = rawName.toUpperCase() === "INBOX" ? "INBOX" : decodeMailboxName(rawName);
  const upperFlags = flags.map((flag) => flag.toUpperCase());
  return {
    name,
    delimiter,
    flags,
    specialUse: specialUseOf(name, flags),
    selectable: !upperFlags.includes("\\NOSELECT") && !upperFlags.includes("\\NONEXISTENT"),
  };
}

// Servers that do not send special-use attributes still use well-known names, so those fill the gaps.
function withInferredUses(mailboxes: ImapMailbox[]) {
  const claimed = new Set(mailboxes.map((mailbox) => mailbox.specialUse).filter(Boolean));
  return mailboxes.map((mailbox) => {
    if (mailbox.specialUse || !mailbox.selectable) return mailbox;
    const name = mailbox.name.toLowerCase();
    const inferred = Object.hasOwn(specialUseNames, name) ? specialUseNames[name] : null;
    if (!inferred || claimed.has(inferred)) return mailbox;
    claimed.add(inferred);
    return { ...mailbox, specialUse: inferred };
  });
}

export function specialMailbox(mailboxes: ImapMailbox[], use: SpecialUse) {
  return mailboxes.find((mailbox) => mailbox.specialUse === use) ?? null;
}

function searchString(value: string): CommandPart {
  return isQuotable(value) ? quoted(value) : { literal: utf8Bytes(value) };
}

export function searchCriteria(query: SearchQuery): { parts: CommandPart[]; utf8: boolean } {
  const parts: CommandPart[] = [];
  let utf8 = false;
  const text = (key: string, value: string | undefined) => {
    const trimmed = value?.trim();
    if (!trimmed) return;
    if (!isQuotable(trimmed)) utf8 = true;
    parts.push(key, searchString(trimmed));
  };
  if (query.uids !== undefined) {
    const uids = query.uids.replace(/\s+/g, "");
    if (!/^(\d+|\*)(:(\d+|\*))?(,(\d+|\*)(:(\d+|\*))?)*$/.test(uids)) {
      throw new Error(`${query.uids} is not a UID range such as 100:200 or 5,7,9.`);
    }
    parts.push("UID", uids);
  }
  if (query.since !== undefined) parts.push("SINCE", imapDate(query.since));
  if (query.before !== undefined) parts.push("BEFORE", imapDate(query.before));
  text("FROM", query.from);
  text("TO", query.to);
  text("CC", query.cc);
  text("SUBJECT", query.subject);
  text("BODY", query.body);
  text("TEXT", query.text);
  const messageId = query.messageId?.trim();
  if (messageId) {
    if (!isQuotable(messageId)) utf8 = true;
    parts.push("HEADER", "Message-ID", searchString(messageId));
  }
  if (query.seen !== undefined) parts.push(query.seen ? "SEEN" : "UNSEEN");
  if (query.flagged !== undefined) parts.push(query.flagged ? "FLAGGED" : "UNFLAGGED");
  if (query.answered !== undefined) parts.push(query.answered ? "ANSWERED" : "UNANSWERED");
  if (query.larger !== undefined)
    parts.push("LARGER", String(Math.max(0, Math.floor(query.larger))));
  if (query.smaller !== undefined) {
    parts.push("SMALLER", String(Math.max(0, Math.floor(query.smaller))));
  }
  if (parts.length === 0) parts.push("ALL");
  return { parts, utf8 };
}

type FetchEntry = {
  uid: number;
  flags: string[] | null;
  internalDate: string | null;
  size: number | null;
  raw: Uint8Array | null;
};

function fetchEntryOf(response: ImapResponse): FetchEntry | null {
  if (response.kind !== "data") return null;
  if (textOfValue(response.values[1]).toUpperCase() !== "FETCH") return null;
  const items = listOfValue(response.values[2]);
  const entry: FetchEntry = { uid: 0, flags: null, internalDate: null, size: null, raw: null };
  for (let index = 0; index + 1 < items.length; index += 2) {
    const key = textOfValue(items[index]).toUpperCase();
    const value = items[index + 1];
    if (key === "UID") entry.uid = numberOfValue(value) ?? 0;
    else if (key === "FLAGS") entry.flags = listOfValue(value).map((flag) => textOfValue(flag));
    else if (key === "INTERNALDATE") entry.internalDate = parseInternalDate(textOfValue(value));
    else if (key === "RFC822.SIZE") entry.size = numberOfValue(value);
    else if (key.startsWith("BODY[") || key === "RFC822" || key === "RFC822.HEADER") {
      entry.raw = bytesOfValue(value);
    }
  }
  return entry.uid > 0 ? entry : null;
}

// A server may report flag changes for other messages in the middle of a FETCH, so only the
// requested UIDs are taken.
function mergeFetch(
  target: Map<number, FetchEntry>,
  responses: ImapResponse[],
  requested: Set<number>,
) {
  for (const response of responses) {
    const entry = fetchEntryOf(response);
    if (!entry || !requested.has(entry.uid)) continue;
    const existing = target.get(entry.uid);
    if (!existing) {
      target.set(entry.uid, entry);
      continue;
    }
    existing.flags = entry.flags ?? existing.flags;
    existing.internalDate = entry.internalDate ?? existing.internalDate;
    existing.size = entry.size ?? existing.size;
    existing.raw = entry.raw ?? existing.raw;
  }
}

function chunked<T>(items: T[], size: number) {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size)
    out.push(items.slice(index, index + size));
  return out;
}

function copyUidOf(result: CommandResult, sourceCount: number) {
  const codes = [
    result.code,
    ...result.untagged.map((response) => (response.kind === "status" ? response.code : null)),
  ];
  for (const candidate of codes) {
    const code = codeNamed(candidate, "COPYUID");
    if (!code) continue;
    const uidValidity = numberOfValue(code[1]);
    const from = expandUidSet(textOfValue(code[2]), sourceCount * 2);
    const to = expandUidSet(textOfValue(code[3]), sourceCount * 2);
    if (uidValidity === null) continue;
    const uids =
      from && to && from.length === to.length
        ? from.map((uid, index) => ({ from: uid, to: to[index] as number }))
        : [];
    return { uidValidity, uids };
  }
  return { uidValidity: null, uids: [] };
}

export function createImapClient(socket: PluginSocket, options: ImapOptions = {}): ImapClient {
  const commandBytes = options.maxResponseBytes ?? defaultCommandBytes;
  const reader = createByteReader(socket, {
    closed: closedMessage,
    tooLarge:
      "iCloud Mail sent more data than allowed for one request, so the connection was closed.",
  });
  let capabilities = new Set<string>();
  let tagCounter = 0;
  let closed = false;
  let loggedInUser: string | null = null;
  let selected: MailboxInfo | null = null;
  let chain: Promise<void> = Promise.resolve();

  function close() {
    if (closed) return;
    closed = true;
    selected = null;
    socket.close();
  }

  function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = chain.then(task);
    chain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  function hasCapability(name: string) {
    return capabilities.has(name.toUpperCase());
  }

  async function readResponse() {
    return parseResponse(await readRawResponse(reader));
  }

  function literalHeader(size: number) {
    const nonSync =
      hasCapability("LITERAL+") || (hasCapability("LITERAL-") && size <= nonSyncLiteralMaxBytes);
    return { text: nonSync ? `{${size}+}` : `{${size}}`, sync: !nonSync };
  }

  async function execute(
    parts: CommandPart[],
    maxBytes = commandBytes,
    hideServerText = false,
  ): Promise<CommandResult> {
    if (closed) throw new Error(closedMessage);
    const tag = `A${++tagCounter}`;
    const words = typeof parts[0] === "string" ? parts[0].split(" ") : [];
    const verb = words.slice(0, words[0] === "UID" ? 2 : 1).join(" ") || "the command";
    const context = `iCloud Mail refused ${verb}`;
    const untagged: ImapResponse[] = [];
    let farewell: string | null = null;
    reader.limit(maxBytes);

    const settle = (response: ImapResponse): CommandResult | null => {
      if (response.kind === "tagged" && response.tag === tag) {
        if (response.status !== "OK") {
          const status = response.status === "NO" ? "NO" : "BAD";
          if (hideServerText) throw quietCommandError(status, response.code, context);
          throw commandError(status, response.code, response.text, context);
        }
        return { untagged, code: response.code, text: response.text };
      }
      if (response.kind === "status" && response.status === "BYE") farewell = response.text;
      if (response.kind !== "tagged" && response.kind !== "continuation") untagged.push(response);
      return null;
    };

    try {
      let pending = tag;
      for (const part of parts) {
        if (typeof part === "string") {
          pending += ` ${part}`;
          continue;
        }
        const header = literalHeader(part.literal.length);
        await socket.write(`${pending} ${header.text}\r\n`);
        pending = "";
        if (header.sync) {
          for (;;) {
            const response = await readResponse();
            if (response.kind === "continuation") break;
            const done = settle(response);
            if (done) throw new Error(`${context}: the server ended the command early.`);
          }
        }
        await socket.write(part.literal);
      }
      await socket.write(`${pending}\r\n`);
      for (;;) {
        const done = settle(await readResponse());
        if (done) return done;
      }
    } catch (error) {
      if (isImapCommandError(error)) throw error;
      close();
      if (
        farewell &&
        !hideServerText &&
        error instanceof Error &&
        error.message === closedMessage
      ) {
        throw new Error(`iCloud Mail closed the connection: ${farewell}`);
      }
      throw error;
    }
  }

  async function refreshCapabilities(code: ImapValue[] | null) {
    if (code && textOfValue(code[0]).toUpperCase() === "CAPABILITY") {
      capabilities = capabilitiesOfList(code);
      return;
    }
    const result = await execute(["CAPABILITY"], smallReplyBytes);
    for (const response of result.untagged) {
      if (
        response.kind === "data" &&
        textOfValue(response.values[0]).toUpperCase() === "CAPABILITY"
      ) {
        capabilities = capabilitiesOfList(response.values);
      }
    }
  }

  async function greet() {
    reader.limit(smallReplyBytes);
    try {
      const greeting = await readResponse();
      if (
        greeting.kind !== "status" ||
        (greeting.status !== "OK" && greeting.status !== "PREAUTH")
      ) {
        const text = greeting.kind === "status" || greeting.kind === "tagged" ? greeting.text : "";
        throw new Error(`iCloud Mail refused the connection${text ? `: ${text}` : "."}`);
      }
      await refreshCapabilities(greeting.code);
    } catch (error) {
      close();
      throw error;
    }
  }

  async function login(user: string, password: string) {
    if (hasCapability("LOGINDISABLED")) {
      throw new Error("iCloud Mail does not allow password sign-in on this connection.");
    }
    const result = await execute(
      ["LOGIN", astring(user), astring(password)],
      smallReplyBytes,
      true,
    );
    loggedInUser = user;
    await refreshCapabilities(result.code);
  }

  async function selectNow(mailbox: string, readOnly: boolean): Promise<MailboxInfo> {
    const name = normalizeMailbox(mailbox);
    selected = null;
    let result: CommandResult;
    try {
      result = await execute([readOnly ? "EXAMINE" : "SELECT", mailboxArgument(name)]);
    } catch (error) {
      if (!isImapCommandError(error)) throw error;
      throw commandError(
        error.imapStatus,
        error.imapCode ? [error.imapCode] : null,
        error.serverText,
        `iCloud Mail could not open the mailbox "${name}"`,
      );
    }
    const info: MailboxInfo = {
      name,
      exists: 0,
      uidValidity: 0,
      uidNext: null,
      flags: [],
      permanentFlags: [],
      readOnly,
    };
    for (const response of result.untagged) {
      if (response.kind === "data") {
        const [first, second] = response.values;
        if (textOfValue(second).toUpperCase() === "EXISTS") info.exists = numberOfValue(first) ?? 0;
        else if (textOfValue(first).toUpperCase() === "FLAGS") {
          info.flags = listOfValue(second).map((flag) => textOfValue(flag));
        }
      }
      const uidValidity = codeOf(response, "UIDVALIDITY");
      if (uidValidity) info.uidValidity = numberOfValue(uidValidity[1]) ?? 0;
      const uidNext = codeOf(response, "UIDNEXT");
      if (uidNext) info.uidNext = numberOfValue(uidNext[1]);
      const permanent = codeOf(response, "PERMANENTFLAGS");
      if (permanent)
        info.permanentFlags = listOfValue(permanent[1]).map((flag) => textOfValue(flag));
    }
    if (codeNamed(result.code, "READ-ONLY")) info.readOnly = true;
    if (info.uidValidity <= 0) {
      throw new Error(`iCloud Mail did not report a UIDVALIDITY for the mailbox "${name}".`);
    }
    selected = info;
    return info;
  }

  async function ensureSelected(mailbox: string, writable: boolean) {
    const name = normalizeMailbox(mailbox);
    if (selected && selected.name === name && (!writable || !selected.readOnly)) return selected;
    return selectNow(name, !writable);
  }

  async function listMailboxes() {
    const result = await execute(["LIST", '""', '"*"']);
    const mailboxes: ImapMailbox[] = [];
    for (const response of result.untagged) {
      if (response.kind !== "data") continue;
      if (textOfValue(response.values[0]).toUpperCase() !== "LIST") continue;
      const mailbox = mailboxOfList(response.values);
      if (mailbox) mailboxes.push(mailbox);
    }
    return withInferredUses(mailboxes);
  }

  async function status(mailbox: string): Promise<MailboxStatus> {
    const name = normalizeMailbox(mailbox);
    const result = await execute(
      ["STATUS", mailboxArgument(name), "(MESSAGES UIDNEXT UIDVALIDITY UNSEEN)"],
      smallReplyBytes,
    );
    const values = new Map<string, number | null>();
    for (const response of result.untagged) {
      if (response.kind !== "data") continue;
      if (textOfValue(response.values[0]).toUpperCase() !== "STATUS") continue;
      const items = listOfValue(response.values[2]);
      for (let index = 0; index + 1 < items.length; index += 2) {
        values.set(textOfValue(items[index]).toUpperCase(), numberOfValue(items[index + 1]));
      }
    }
    const uidValidity = values.get("UIDVALIDITY") ?? null;
    const uidNext = values.get("UIDNEXT") ?? null;
    if (uidValidity === null || uidNext === null) {
      throw new Error(`iCloud Mail did not report the status of the mailbox "${name}".`);
    }
    return {
      name,
      messages: values.get("MESSAGES") ?? null,
      unseen: values.get("UNSEEN") ?? null,
      uidValidity,
      uidNext,
    };
  }

  async function search(mailbox: string, query: SearchQuery) {
    await ensureSelected(mailbox, false);
    const criteria = searchCriteria(query);
    const prefix: CommandPart[] = criteria.utf8 ? ["UID SEARCH CHARSET UTF-8"] : ["UID SEARCH"];
    const result = await execute([...prefix, ...criteria.parts]);
    const found: number[] = [];
    for (const response of result.untagged) {
      if (response.kind !== "data") continue;
      if (textOfValue(response.values[0]).toUpperCase() !== "SEARCH") continue;
      for (const value of response.values.slice(1)) {
        const uid = numberOfValue(value);
        if (uid !== null) found.push(uid);
      }
    }
    return validUids(found);
  }

  async function fetchItems(
    uids: number[],
    items: string,
    maxBytes: number,
    into: Map<number, FetchEntry>,
  ) {
    const result = await execute(["UID FETCH", compressUids(uids), items], maxBytes);
    mergeFetch(into, result.untagged, new Set(uids));
  }

  async function fetchMessages(mailbox: string, uids: number[], fetchOptions: FetchOptions = {}) {
    await ensureSelected(mailbox, false);
    const wanted = validUids(uids);
    if (wanted.length === 0) return [];
    const body = fetchOptions.body ?? "headers";
    const batchSize = Math.max(1, fetchOptions.batchSize ?? defaultBatchSize);
    const maxMessageBytes = fetchOptions.maxMessageBytes ?? defaultMaxMessageBytes;
    const entries = new Map<number, FetchEntry>();
    const headerLimit = fetchOptions.maxHeaderBytes ?? headerAllowanceBytes;
    const headerSection = `BODY.PEEK[HEADER]<0.${headerLimit}>`;
    const metaItems =
      body === "headers"
        ? `(UID FLAGS INTERNALDATE RFC822.SIZE ${headerSection})`
        : "(UID FLAGS INTERNALDATE RFC822.SIZE)";
    const perMessageBytes = headerLimit + 1024;
    for (const batch of chunked(wanted, batchSize)) {
      await fetchItems(batch, metaItems, batch.length * perMessageBytes + smallReplyBytes, entries);
    }
    const truncated = new Set<number>();
    if (body === "full") {
      const small: FetchEntry[] = [];
      const large: number[] = [];
      for (const entry of entries.values()) {
        if ((entry.size ?? 0) <= maxMessageBytes) small.push(entry);
        else large.push(entry.uid);
      }
      let batch: FetchEntry[] = [];
      let batchBytes = 0;
      const flush = async () => {
        if (batch.length === 0) return;
        const limit = Math.ceil(batchBytes * 1.1) + batch.length * headerAllowanceBytes;
        await fetchItems(
          batch.map((entry) => entry.uid),
          "(UID BODY.PEEK[])",
          limit,
          entries,
        );
        batch = [];
        batchBytes = 0;
      };
      for (const entry of small) {
        const size = entry.size ?? 0;
        if (batch.length >= batchSize || (batch.length > 0 && batchBytes + size > fullBatchBytes)) {
          await flush();
        }
        batch.push(entry);
        batchBytes += size;
      }
      await flush();
      for (const group of chunked(large, batchSize)) {
        await fetchItems(
          group,
          `(UID ${headerSection})`,
          group.length * perMessageBytes + smallReplyBytes,
          entries,
        );
        for (const uid of group) truncated.add(uid);
      }
    }
    return wanted.flatMap((uid): FetchedMessage[] => {
      const entry = entries.get(uid);
      if (!entry) return [];
      return [
        {
          uid,
          flags: entry.flags ?? [],
          internalDate: entry.internalDate,
          size: entry.size ?? entry.raw?.length ?? 0,
          raw: body === "none" ? null : entry.raw,
          truncated: truncated.has(uid),
        },
      ];
    });
  }

  // The partial fetch caps what the server may send, so a size it misreported cannot overrun the limit.
  async function fetchBody(mailbox: string, uid: number, maxBytes: number) {
    await ensureSelected(mailbox, false);
    const [wanted] = validUids([uid]);
    if (wanted === undefined) return null;
    const entries = new Map<number, FetchEntry>();
    await fetchItems(
      [wanted],
      `(UID BODY.PEEK[]<0.${maxBytes + 1}>)`,
      maxBytes + 1 + smallReplyBytes,
      entries,
    );
    const raw = entries.get(wanted)?.raw;
    if (!raw) return null;
    return raw.length > maxBytes
      ? { raw: raw.subarray(0, maxBytes), truncated: true }
      : { raw, truncated: false };
  }

  async function store(mailbox: string, uids: number[], flags: string[], add: boolean) {
    const wanted = validUids(uids);
    if (wanted.length === 0 || flags.length === 0) return;
    const list = flagList(flags);
    await ensureSelected(mailbox, true);
    await execute([
      "UID STORE",
      compressUids(wanted),
      add ? "+FLAGS.SILENT" : "-FLAGS.SILENT",
      list,
    ]);
  }

  async function move(mailbox: string, uids: number[], destination: string): Promise<MoveResult> {
    const wanted = validUids(uids);
    if (wanted.length === 0) return { uidValidity: null, uids: [], expunged: true };
    await ensureSelected(mailbox, true);
    const set = compressUids(wanted);
    const target = mailboxArgument(destination);
    if (hasCapability("MOVE")) {
      const result = await execute(["UID MOVE", set, target]);
      return { ...copyUidOf(result, wanted.length), expunged: true };
    }
    const mapping = copyUidOf(await execute(["UID COPY", set, target]), wanted.length);
    await execute(["UID STORE", set, "+FLAGS.SILENT", "(\\Deleted)"]);
    if (!hasCapability("UIDPLUS")) return { ...mapping, expunged: false };
    await execute(["UID EXPUNGE", set]);
    return { ...mapping, expunged: true };
  }

  async function expunge(mailbox: string, uids: number[]) {
    const wanted = validUids(uids);
    if (wanted.length === 0) return;
    if (!hasCapability("UIDPLUS")) {
      throw new Error("iCloud Mail cannot permanently delete single emails on this connection.");
    }
    await ensureSelected(mailbox, true);
    const set = compressUids(wanted);
    await execute(["UID STORE", set, "+FLAGS.SILENT", "(\\Deleted)"]);
    await execute(["UID EXPUNGE", set]);
  }

  async function append(
    mailbox: string,
    message: Uint8Array,
    appendOptions: { flags?: string[]; date?: Date } = {},
  ): Promise<AppendResult> {
    const name = normalizeMailbox(mailbox);
    const parts: CommandPart[] = ["APPEND", mailboxArgument(name)];
    if (appendOptions.flags && appendOptions.flags.length > 0)
      parts.push(flagList(appendOptions.flags));
    if (appendOptions.date) parts.push(quoted(imapDateTime(appendOptions.date)));
    parts.push({ literal: message });
    let result: CommandResult;
    try {
      result = await execute(parts, smallReplyBytes);
    } catch (error) {
      if (isImapCommandError(error) && error.imapCode === "TRYCREATE") {
        throw new Error(`iCloud Mail has no mailbox named "${name}".`);
      }
      throw error;
    }
    const code = codeNamed(result.code, "APPENDUID");
    const uidValidity = numberOfValue(code?.[1]);
    const uid = numberOfValue(code?.[2]);
    return uidValidity !== null && uid !== null ? { uidValidity, uid } : null;
  }

  async function logout() {
    if (closed) return;
    try {
      await execute(["LOGOUT"], smallReplyBytes);
    } catch {
      return;
    } finally {
      close();
    }
  }

  return {
    capabilities: () => new Set(capabilities),
    hasCapability,
    user: () => loggedInUser,
    isClosed: () => closed,
    greet,
    run: (parts, runOptions) => exclusive(() => execute(parts, runOptions?.maxBytes)),
    login: (user, password) => exclusive(() => login(user, password)),
    listMailboxes: () => exclusive(listMailboxes),
    select: (mailbox, selectOptions) =>
      exclusive(() => selectNow(mailbox, selectOptions?.readOnly ?? false)),
    status: (mailbox) => exclusive(() => status(mailbox)),
    search: (mailbox, query) => exclusive(() => search(mailbox, query)),
    fetch: (mailbox, uids, fetchOptions) =>
      exclusive(() => fetchMessages(mailbox, uids, fetchOptions)),
    fetchBody: (mailbox, uid, maxBytes) => exclusive(() => fetchBody(mailbox, uid, maxBytes)),
    addFlags: (mailbox, uids, flags) => exclusive(() => store(mailbox, uids, flags, true)),
    removeFlags: (mailbox, uids, flags) => exclusive(() => store(mailbox, uids, flags, false)),
    move: (mailbox, uids, destination) => exclusive(() => move(mailbox, uids, destination)),
    expunge: (mailbox, uids) => exclusive(() => expunge(mailbox, uids)),
    append: (mailbox, message, appendOptions) =>
      exclusive(() => append(mailbox, message, appendOptions)),
    logout: () => exclusive(logout),
    close,
  };
}

export async function connectImap(net: PluginNet, options: ImapOptions = {}) {
  const socket = await net.connect({
    host: options.host ?? imapHost,
    port: options.port ?? imapPort,
    tls: true,
    timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
  });
  const client = createImapClient(socket, options);
  await client.greet();
  return client;
}

export function loginUsersOf(credentials: ImapCredentials) {
  const email = credentials.email.trim();
  const localPart = email.includes("@") ? email.slice(0, email.lastIndexOf("@")) : email;
  const preferred = credentials.user?.trim();
  return [...new Set([preferred, localPart, email].filter((user): user is string => !!user))];
}

function checkedCredentials(credentials: ImapCredentials) {
  const email = credentials.email.trim();
  const password = credentials.password.trim();
  if (!email || !password) {
    throw new Error("The plugin has no iCloud Mail address or app-specific password.");
  }
  return { ...credentials, email, password };
}

export async function accountKeyOf(email: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(email.trim().toLowerCase()),
  );
  return Buffer.from(digest).subarray(0, 12).toString("hex");
}

// Apple says the IMAP user name is usually the part of the address before the @, and the full
// address otherwise. The name that worked is tried first next time, so accounts that need the full
// address do not start every connection with a failed LOGIN.
export async function loginWithFallback(
  client: ImapClient,
  credentials: ImapCredentials,
  reconnect?: () => Promise<ImapClient>,
): Promise<ImapClient> {
  const checked = checkedCredentials(credentials);
  const key = await accountKeyOf(checked.email);
  const remembered = workingLogins.get(key);
  const users = loginUsersOf({ ...checked, user: checked.user?.trim() || remembered });
  let current = client;
  for (const [index, user] of users.entries()) {
    try {
      if (current.isClosed()) {
        if (!reconnect) throw new Error(closedMessage);
        current = await reconnect();
      }
      await current.login(user, checked.password);
      workingLogins.set(key, user);
      return current;
    } catch (error) {
      if (!isAuthFailure(error)) throw error;
      if (user === remembered) workingLogins.delete(key);
      if (index === users.length - 1) throw new Error(authFailureMessage(checked.email));
    }
  }
  throw new Error(authFailureMessage(checked.email));
}

export async function withImap<T>(
  net: PluginNet,
  credentials: ImapCredentials,
  signal: AbortSignal | undefined,
  task: (client: ImapClient) => Promise<T>,
  options: ImapOptions = {},
): Promise<T> {
  signal?.throwIfAborted();
  checkedCredentials(credentials);
  let client = await connectImap(net, options);
  const onAbort = () => client.close();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    client = await loginWithFallback(client, credentials, async () => {
      client = await connectImap(net, options);
      return client;
    });
    signal?.throwIfAborted();
    return await task(client);
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await client.logout();
  }
}
