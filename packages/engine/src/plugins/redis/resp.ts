import type { PluginSocket } from "../contract.ts";
import { createByteReader, utf8Bytes, utf8Text } from "../icloud-mail/byte-reader.ts";
import type { ByteReader } from "../icloud-mail/byte-reader.ts";

export type RedisErrorReply = { redisError: string };

export type RedisReply = string | number | null | RedisErrorReply | RedisReply[];

export const maxReplyBytes = 5 * 1024 * 1024;

export const replyTooLargeMessage =
  "Redis sent more than 5 MB in one reply, which is the most that can be read. Ask for less, such as fewer items or a narrower range.";

export const notRedisMessage =
  "The server did not answer like a Redis server. Check the host and port in the connection URL.";

const maxDepth = 32;
const replyTypes = "+-:$*";

export function createReplyReader(socket: PluginSocket, closedMessage: string) {
  return createByteReader(socket, { closed: closedMessage, tooLarge: replyTooLargeMessage });
}

export function encodeCommand(args: string[]) {
  const parts = [utf8Bytes(`*${args.length}\r\n`)];
  for (const arg of args) {
    const bytes = utf8Bytes(arg);
    parts.push(utf8Bytes(`$${bytes.length}\r\n`), bytes, utf8Bytes("\r\n"));
  }
  const encoded = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    encoded.set(part, offset);
    offset += part.length;
  }
  return encoded;
}

function integerOf(text: string) {
  if (!/^-?\d+$/.test(text)) throw new Error(notRedisMessage);
  return Number(text);
}

async function parse(reader: ByteReader, depth: number): Promise<RedisReply> {
  if (depth > maxDepth) throw new Error(notRedisMessage);
  const line = utf8Text(await reader.line());
  const type = line.charAt(0);
  const rest = line.slice(1);
  if (!type || !replyTypes.includes(type)) throw new Error(notRedisMessage);
  if (type === "+") return rest;
  if (type === "-") return { redisError: rest };
  if (type === ":") {
    const number = integerOf(rest);
    return Number.isSafeInteger(number) ? number : rest;
  }
  const length = integerOf(rest);
  if (length === -1) return null;
  if (length < 0) throw new Error(notRedisMessage);
  if (type === "$") {
    const data = await reader.bytes(length + 2);
    if (data[length] !== 13 || data[length + 1] !== 10) throw new Error(notRedisMessage);
    return utf8Text(data.subarray(0, length));
  }
  const items: RedisReply[] = [];
  for (let index = 0; index < length; index++) items.push(await parse(reader, depth + 1));
  return items;
}

export function readReply(reader: ByteReader, maxBytes = maxReplyBytes) {
  reader.limit(maxBytes);
  return parse(reader, 0);
}

export function isErrorReply(reply: RedisReply): reply is RedisErrorReply {
  return typeof reply === "object" && reply !== null && !Array.isArray(reply);
}

export function errorIn(reply: RedisReply): string | null {
  if (isErrorReply(reply)) return reply.redisError;
  if (!Array.isArray(reply)) return null;
  for (const item of reply) {
    const found = errorIn(item);
    if (found !== null) return found;
  }
  return null;
}
