import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginNet, PluginSocket } from "../contract.ts";
import {
  createReplyReader,
  encodeCommand,
  errorIn,
  isErrorReply,
  notRedisMessage,
  readReply,
} from "./resp.ts";
import type { RedisReply } from "./resp.ts";
import { addressOf, parseRedisUrl } from "./url.ts";
import type { RedisConnection } from "./url.ts";

export type RedisClient = {
  connection: RedisConnection;
  send: (...args: string[]) => Promise<JsonValue>;
  pipeline: (commands: string[][]) => Promise<JsonValue[]>;
  close: () => void;
};

const timeoutMs = 15_000;
const maxHandshakeReplyBytes = 64 * 1024;

const signInRefused =
  "Redis did not accept the sign-in. Check the username and password in the connection URL.";

export function redisErrorMessage(error: string) {
  if (/WRONGPASS|invalid password|invalid username|without any password/i.test(error)) {
    return signInRefused;
  }
  if (error.includes("NOAUTH")) {
    return "Redis requires a password. Add it to the connection URL, such as redis://default:password@host:6379.";
  }
  if (error.includes("WRONGTYPE")) {
    return "The key holds a different type of value than this node works with. Use Get Key Info to check its type, or choose another key.";
  }
  if (error.includes("NOPERM")) {
    return "This Redis user is not allowed to run that command or use that key. Change the user's permissions, or connect as another user.";
  }
  if (error.startsWith("OOM")) {
    return "Redis is out of memory and did not save the change. Free some memory or raise its limit.";
  }
  if (error.startsWith("READONLY")) {
    return "This Redis server is a read-only replica. Connect to the primary server instead.";
  }
  if (error.includes("ITEMTOOBIG")) {
    return "The next item in the list is larger than 4 MB, which is too large to read, so it was left in the list.";
  }
  if (/unknown command '?EVAL|NOSCRIPT|scripting is disabled/i.test(error)) {
    return "This Redis server does not allow scripts, which this node needs. Turn scripting on, or use another server.";
  }
  if (error.includes("CROSSSLOT")) {
    return "This Redis Cluster keeps these keys on different servers, so they cannot be used together. Give the keys the same {tag}.";
  }
  if (error.includes("not an integer")) {
    return "The value is not a whole number, or it is too large to count with.";
  }
  if (error.includes("DB index is out of range")) {
    return "This Redis server does not have the database number in the connection URL. Use /0 or a lower number.";
  }
  return `Redis replied with an error: ${error}`;
}

function connectionErrorOf(error: unknown, connection: RedisConnection) {
  const message = error instanceof Error ? error.message : String(error);
  const address = addressOf(connection);
  if (message.includes("ECONNREFUSED")) {
    return new Error(
      `Nothing is accepting connections at ${address}. Check that Redis is running, and the host and port in the connection URL.`,
    );
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(message)) {
    return new Error(
      `The server ${connection.host} could not be found. Check the host in the connection URL.`,
    );
  }
  if (connection.tls && /wrong version number|packet length too long/i.test(message)) {
    return new Error(
      `${address} does not use TLS. Start the connection URL with redis:// instead of rediss://.`,
    );
  }
  if (connection.tls && /within \d+ seconds?/.test(message)) {
    return new Error(
      `${message} If the server does not use TLS, start the connection URL with redis:// instead of rediss://.`,
    );
  }
  return error;
}

async function open(net: PluginNet, connection: RedisConnection) {
  try {
    return await net.connect({
      host: connection.host,
      port: connection.port,
      tls: connection.tls,
      timeoutMs,
    });
  } catch (error) {
    throw connectionErrorOf(error, connection);
  }
}

function clientOf(socket: PluginSocket, connection: RedisConnection) {
  const hint = connection.tls
    ? ""
    : " If your provider requires TLS, start the URL with rediss://.";
  const reader = createReplyReader(
    socket,
    `${addressOf(connection)} closed the connection.${hint}`,
  );

  async function exchange(commands: string[][], maxBytes?: number) {
    for (const command of commands) await socket.write(encodeCommand(command));
    const replies: RedisReply[] = [];
    for (let index = 0; index < commands.length; index++) {
      replies.push(await readReply(reader, maxBytes));
    }
    return replies;
  }

  async function pipeline(commands: string[][]) {
    const replies = await exchange(commands);
    const error = errorIn(replies);
    if (error !== null) throw new Error(redisErrorMessage(error));
    return replies as JsonValue[];
  }

  async function handshake() {
    const { username, password, database } = connection;
    const greeting =
      username || password ? ["AUTH", ...(username ? [username] : []), password] : ["PING"];
    const [reply = null] = await exchange([greeting], maxHandshakeReplyBytes);
    if (isErrorReply(reply)) {
      if (greeting[0] !== "AUTH") throw new Error(redisErrorMessage(reply.redisError));
      throw new Error(signInRefused);
    }
    if (reply !== "OK" && reply !== "PONG") throw new Error(notRedisMessage);
    if (database) await pipeline([["SELECT", String(database)]]);
  }

  const client: RedisClient = {
    connection,
    send: async (...args) => (await pipeline([args]))[0]!,
    pipeline,
    close: () => socket.close(),
  };
  return { client, handshake };
}

export async function withRedis<T>(
  net: PluginNet,
  installed: InstallValues | null,
  signal: AbortSignal | undefined,
  work: (redis: RedisClient) => Promise<T>,
) {
  const connection = parseRedisUrl(installed?.url);
  signal?.throwIfAborted();
  const { client, handshake } = clientOf(await open(net, connection), connection);
  try {
    await handshake();
    return await work(client);
  } finally {
    client.close();
  }
}
