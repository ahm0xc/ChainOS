import type { PluginNet, PluginSocket } from "../contract.ts";
import type { ByteReader } from "./byte-reader.ts";
import { createByteReader, utf8Text } from "./byte-reader.ts";
import { reinstallHint } from "./imap.ts";

export type SmtpCredentials = { email: string; password: string };

export type SmtpEnvelope = { from: string; recipients: string[] };

export type SmtpOptions = { host?: string; port?: number; timeoutMs?: number; heloName?: string };

export type SmtpResult = { accepted: string[]; reply: string };

export type SmtpRejection = { address: string; code: number; text: string };

type Reply = { code: number; lines: string[]; text: string };

export const smtpHost = "smtp.mail.me.com";
export const smtpPort = 587;

const defaultTimeoutMs = 60_000;
const replyMaxBytes = 64 * 1024;
const envelopeAddress = /^[^\s\p{Cc}<>()[\]\\,;:"]+@[^\s\p{Cc}<>()[\]\\,;:"@]+$/u;

function megabytes(bytes: number) {
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
}

async function readReply(reader: ByteReader): Promise<Reply> {
  reader.limit(replyMaxBytes);
  const lines: string[] = [];
  for (;;) {
    const line = utf8Text(await reader.line());
    const match = line.match(/^(\d{3})([ -]?)(.*)$/);
    if (!match) throw new Error("iCloud Mail sent a reply that could not be read.");
    lines.push(match[3] ?? "");
    if (match[2] !== "-") return { code: Number(match[1]), lines, text: lines.join(" ").trim() };
  }
}

function extensionsOf(reply: Reply) {
  const extensions = new Map<string, string>();
  for (const line of reply.lines.slice(1)) {
    const [keyword = "", ...params] = line.trim().split(/[\s=]+/);
    if (keyword) extensions.set(keyword.toUpperCase(), params.join(" ").toUpperCase());
  }
  return extensions;
}

function base64(text: string) {
  return Buffer.from(text, "utf8").toString("base64");
}

// Lines are normalised to CRLF and any line starting with "." gets a second one, per RFC 5321 4.5.2.
export function smtpData(message: Uint8Array): Uint8Array {
  let out = new Uint8Array(message.length + Math.ceil(message.length / 16) + 8);
  let length = 0;
  const push = (byte: number) => {
    if (length === out.length) {
      const next = new Uint8Array(out.length * 2);
      next.set(out);
      out = next;
    }
    out[length++] = byte;
  };
  let lineStart = true;
  for (let index = 0; index < message.length; index++) {
    const byte = message[index] as number;
    if (byte === 13 || byte === 10) {
      if (byte === 13 && message[index + 1] === 10) index++;
      push(13);
      push(10);
      lineStart = true;
      continue;
    }
    if (lineStart && byte === 46) push(46);
    push(byte);
    lineStart = false;
  }
  if (!lineStart) {
    push(13);
    push(10);
  }
  for (const byte of [46, 13, 10]) push(byte);
  return out.slice(0, length);
}

function checkedAddress(address: string) {
  const trimmed = address.trim();
  if (!envelopeAddress.test(trimmed))
    throw new Error(`${trimmed || "An empty address"} is not an email address.`);
  return trimmed;
}

export function smtpAuthFailureMessage() {
  return `iCloud Mail did not accept the email address or app-specific password for sending. ${reinstallHint}`;
}

// Some servers echo the undecodable sign-in argument, which is the encoded password, so no server
// text is shown for the sign-in steps.
function authFailure(reply: Reply) {
  if (reply.code === 535 || reply.code === 534) return smtpAuthFailureMessage();
  if (reply.code >= 400 && reply.code < 500) {
    return `iCloud Mail could not sign in right now (${reply.code}). Try again in a moment.`;
  }
  return `iCloud Mail could not sign in (${reply.code}).`;
}

function failure(reply: Reply, context: string) {
  if (reply.code === 535 || reply.code === 534) return smtpAuthFailureMessage();
  if (reply.code === 552)
    return `iCloud Mail would not take the email because it is too large (${reply.text}).`;
  if (
    reply.code === 421 ||
    reply.code === 450 ||
    reply.code === 451 ||
    reply.code === 452 ||
    reply.code === 454
  ) {
    return `iCloud Mail could not ${context} right now (${reply.code} ${reply.text}). Try again in a moment.`;
  }
  if (reply.code === 550 || reply.code === 554 || reply.code === 553) {
    return `iCloud Mail rejected the email while trying to ${context} (${reply.code} ${reply.text}).`;
  }
  return `iCloud Mail could not ${context} (${reply.code} ${reply.text}).`;
}

function rejectionMessage(rejected: SmtpRejection[]) {
  const list = rejected.map((item) => `${item.address} (${item.code} ${item.text})`).join(", ");
  return `iCloud Mail refused ${rejected.length === 1 ? "this recipient" : "these recipients"}, so the email was not sent: ${list}`;
}

async function session(
  socket: PluginSocket,
  credentials: SmtpCredentials,
  envelope: { from: string; recipients: string[] },
  data: Uint8Array,
  heloName: string,
) {
  const reader = createByteReader(socket, {
    closed: "iCloud Mail closed the connection before the email was sent.",
    tooLarge: "iCloud Mail sent a reply that was too long.",
  });
  const command = async (line: string) => {
    await socket.write(`${line}\r\n`);
    return readReply(reader);
  };
  const expect = (reply: Reply, codes: number[], context: string) => {
    if (!codes.includes(reply.code)) throw new Error(failure(reply, context));
    return reply;
  };
  const expectSignIn = (reply: Reply, code: number) => {
    if (reply.code !== code) throw new Error(authFailure(reply));
  };

  expect(await readReply(reader), [220], "accept the connection");
  const plain = expect(await command(`EHLO ${heloName}`), [250], "start the session");
  if (!extensionsOf(plain).has("STARTTLS")) {
    throw new Error(
      "iCloud Mail did not offer an encrypted connection, so the email was not sent.",
    );
  }
  expect(await command("STARTTLS"), [220], "start an encrypted connection");
  if (reader.pending() > 0) {
    throw new Error(
      "iCloud Mail sent unexpected data before encryption started, so the email was not sent.",
    );
  }
  await socket.startTls();
  const extensions = extensionsOf(
    expect(await command(`EHLO ${heloName}`), [250], "start the session"),
  );

  const methods = (extensions.get("AUTH") ?? "").split(/\s+/);
  const user = credentials.email.trim();
  const password = credentials.password.trim();
  if (methods.includes("PLAIN")) {
    let reply = await command(`AUTH PLAIN ${base64(`\0${user}\0${password}`)}`);
    if (reply.code === 334) reply = await command(base64(`\0${user}\0${password}`));
    expectSignIn(reply, 235);
  } else if (methods.includes("LOGIN")) {
    expectSignIn(await command("AUTH LOGIN"), 334);
    expectSignIn(await command(base64(user)), 334);
    expectSignIn(await command(base64(password)), 235);
  } else {
    throw new Error("iCloud Mail did not offer a sign-in method this plugin supports.");
  }

  const sizeLimit = Number((extensions.get("SIZE") ?? "").split(/\s+/)[0] ?? 0);
  if (sizeLimit > 0 && data.length > sizeLimit) {
    throw new Error(
      `The email is ${megabytes(data.length)}, which is more than the ${megabytes(sizeLimit)} iCloud Mail accepts. Send smaller attachments.`,
    );
  }
  const needsUtf8 = [envelope.from, ...envelope.recipients].some((address) =>
    /[^\x20-\x7e]/.test(address),
  );
  if (needsUtf8 && !extensions.has("SMTPUTF8")) {
    throw new Error("iCloud Mail cannot send to or from addresses with non-ASCII characters.");
  }
  const mailParams = [
    extensions.has("SIZE") ? ` SIZE=${data.length}` : "",
    needsUtf8 ? " SMTPUTF8" : "",
  ].join("");
  const sender = await command(`MAIL FROM:<${envelope.from}>${mailParams}`);
  if (sender.code === 550 || sender.code === 553 || sender.code === 554) {
    throw new Error(
      `iCloud Mail would not send from ${envelope.from} (${sender.code} ${sender.text}). The sender must be your iCloud Mail address or one of its aliases.`,
    );
  }
  expect(sender, [250], "accept the sender");

  const accepted: string[] = [];
  const rejected: SmtpRejection[] = [];
  for (const address of envelope.recipients) {
    const reply = await command(`RCPT TO:<${address}>`);
    if (reply.code === 250 || reply.code === 251) accepted.push(address);
    else if (reply.code === 535 || reply.code === 530) throw new Error(authFailure(reply));
    else rejected.push({ address, code: reply.code, text: reply.text });
  }
  if (rejected.length > 0) {
    await command("RSET").catch(() => null);
    throw new Error(rejectionMessage(rejected));
  }

  expect(await command("DATA"), [354], "accept the email");
  reader.limit(replyMaxBytes);
  await socket.write(data);
  const sent = expect(await readReply(reader), [250], "send the email");
  await command("QUIT").catch(() => null);
  return { accepted, reply: `${sent.code} ${sent.text}` };
}

// Every recipient must be accepted before DATA, so a partly rejected list sends nothing at all.
export async function sendSmtp(
  net: PluginNet,
  credentials: SmtpCredentials,
  envelope: SmtpEnvelope,
  message: Uint8Array,
  signal?: AbortSignal,
  options: SmtpOptions = {},
): Promise<SmtpResult> {
  signal?.throwIfAborted();
  if (!credentials.email.trim() || !credentials.password.trim()) {
    throw new Error("The plugin has no iCloud Mail address or app-specific password.");
  }
  const from = checkedAddress(envelope.from);
  const recipients = [...new Set(envelope.recipients.map(checkedAddress))];
  if (recipients.length === 0) throw new Error("The email needs at least one recipient.");
  const data = smtpData(message);
  const socket = await net.connect({
    host: options.host ?? smtpHost,
    port: options.port ?? smtpPort,
    tls: false,
    timeoutMs: options.timeoutMs ?? defaultTimeoutMs,
  });
  const onAbort = () => socket.close();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await session(
      socket,
      credentials,
      { from, recipients },
      data,
      options.heloName ?? "[127.0.0.1]",
    );
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    socket.close();
  }
}
