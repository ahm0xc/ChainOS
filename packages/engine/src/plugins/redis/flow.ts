import { z } from "zod";

import { textOf } from "../../expressions.ts";
import { done } from "../core/resolve.ts";
import { keyField, redisAction } from "./define.ts";
import {
  fieldArgsOf,
  keyOf,
  listItemsOf,
  listOf,
  optionalNumberOf,
  requireText,
  wholeNumberOf,
} from "./input.ts";
import { commandOutput, publishOutput, rateLimitOutput, streamAddOutput } from "./outputs.ts";
import { redisSamples } from "./samples.ts";

const refusedCommands = new Set([
  "SUBSCRIBE",
  "PSUBSCRIBE",
  "SSUBSCRIBE",
  "MONITOR",
  "SYNC",
  "PSYNC",
  "BLPOP",
  "BRPOP",
  "BLMOVE",
  "BRPOPLPUSH",
  "BZPOPMIN",
  "BZPOPMAX",
  "BLMPOP",
  "BZMPOP",
  "WAIT",
  "WAITAOF",
  "CLIENT",
  "QUIT",
  "RESET",
  "SHUTDOWN",
  "HELLO",
  "AUTH",
  "SELECT",
  "MULTI",
  "EXEC",
]);

function commandOf(name: string, args: string[]) {
  const command = name.toUpperCase();
  if (/\s/.test(command)) {
    throw new Error("Enter only the command name in Command, and put the rest in Arguments.");
  }
  const blocks =
    (command === "XREAD" || command === "XREADGROUP") &&
    args.some((arg) => arg.toUpperCase() === "BLOCK");
  if (blocks || refusedCommands.has(command)) {
    throw new Error(
      `${command}${blocks ? " with BLOCK" : ""} cannot be run here, because it waits for data or changes how the connection works.`,
    );
  }
  return command;
}

export const flowActions = {
  publish_message: redisAction({
    label: "Publish Message",
    description: "Send a message to the subscribers of a channel.",
    keyPrefix: "redis_publish",
    docs: {
      result:
        "{ channel, receivers }. receivers is how many subscribers got the message. Nothing is kept for later subscribers.",
    },
    output: publishOutput,
    sample: redisSamples.published,
    config: z.object({ channel: z.json().default(""), message: z.json().default("") }),
    fields: [
      { kind: "text", name: "channel", label: "Channel", placeholder: "orders" },
      {
        kind: "textarea",
        name: "message",
        label: "Message",
        rows: 4,
        help: "Objects and lists from expressions are sent as JSON.",
      },
    ],
    plan: (config) => {
      const channel = requireText(config.channel, "Enter a channel.");
      const message = textOf(config.message);
      return async (redis) =>
        done({ channel, receivers: await redis.send("PUBLISH", channel, message) });
    },
  }),
  add_to_stream: redisAction({
    label: "Add to Stream",
    description: "Append an entry to a stream.",
    keyPrefix: "redis_stream_add",
    docs: { result: "{ stream, id }, where id is the ID Redis gave the entry." },
    output: streamAddOutput,
    sample: redisSamples.streamAdded,
    config: z.object({
      key: z.json().default(""),
      fields: z.array(z.object({ key: z.string(), value: z.json() })).default([]),
      maxLength: z.json().default(""),
    }),
    fields: [
      { kind: "text", name: "key", label: "Stream", placeholder: "events" },
      {
        kind: "pairs",
        name: "fields",
        label: "Fields",
        keyPlaceholder: "type",
        valuePlaceholder: "signup",
      },
      {
        kind: "text",
        name: "maxLength",
        label: "Keep about",
        help: "Optional. Trims the oldest entries to about this many.",
      },
    ],
    plan: (config) => {
      const stream = requireText(config.key, "Enter a stream.");
      const args = fieldArgsOf(config.fields);
      const maxLength = optionalNumberOf(config.maxLength, { label: "Keep about", min: 1 });
      const trim = maxLength === null ? [] : ["MAXLEN", "~", String(maxLength)];
      return async (redis) =>
        done({ stream, id: await redis.send("XADD", stream, ...trim, "*", ...args) });
    },
  }),
  rate_limit: redisAction({
    label: "Rate Limit",
    description: "Let only so many runs through in a time window.",
    category: "logic",
    keyPrefix: "redis_rate_limit",
    docs: {
      result: "{ allowed, count, limit, remaining, resetInSeconds }.",
      outputs: "allowed, limited",
    },
    output: rateLimitOutput,
    sample: redisSamples.rateLimit,
    config: z.object({
      key: z.json().default(""),
      limit: z.json().default("10"),
      windowSeconds: z.json().default("60"),
    }),
    fields: [
      {
        ...keyField,
        placeholder: "limit:{{ trigger.body.userId }}",
        help: "Runs with the same key share a limit.",
      },
      { kind: "text", name: "limit", label: "Limit", placeholder: "10" },
      { kind: "text", name: "windowSeconds", label: "Window in seconds", placeholder: "60" },
    ],
    outputs: () => [
      { id: "allowed", label: "Allowed" },
      { id: "limited", label: "Limited" },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const limit = wholeNumberOf(config.limit, { label: "Limit", min: 1 });
      const window = wholeNumberOf(config.windowSeconds, { label: "Window in seconds", min: 1 });
      return async (redis) => {
        const replies = await redis.pipeline([
          ["MULTI"],
          ["SET", key, "0", "EX", String(window), "NX"],
          ["INCR", key],
          ["TTL", key],
          ["EXEC"],
        ]);
        const [count, left] = listOf(replies[4]!).slice(1).map(Number);
        if (left! < 0) await redis.send("EXPIRE", key, String(window));
        const ttl = left! < 0 ? window : left;
        const allowed = count! <= limit;
        return done(
          {
            allowed,
            count: count!,
            limit,
            remaining: Math.max(0, limit - count!),
            resetInSeconds: ttl!,
          },
          allowed ? "allowed" : "limited",
        );
      };
    },
  }),
  run_command: redisAction({
    label: "Run Command",
    description: "Run any other Redis command and get its reply.",
    keyPrefix: "redis_command",
    docs: {
      result:
        "{ command, reply }. reply is the answer from Redis as JSON. Commands that wait for data or change the connection are refused.",
    },
    output: commandOutput,
    sample: redisSamples.command,
    config: z.object({ command: z.json().default(""), args: z.json().default("") }),
    fields: [
      { kind: "text", name: "command", label: "Command", placeholder: "HINCRBY" },
      {
        kind: "textarea",
        name: "args",
        label: "Arguments",
        rows: 4,
        placeholder: "user:42\nvisits\n1",
        help: "One argument per line, or a list from another node.",
      },
    ],
    plan: async (config, context) => {
      const args = textOf(config.args).trim()
        ? await listItemsOf(context, "args", config.args, "Enter the arguments.")
        : [];
      const command = commandOf(requireText(config.command, "Enter a command."), args);
      return async (redis) => done({ command, reply: await redis.send(command, ...args) });
    },
  }),
};
