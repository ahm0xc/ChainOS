import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { done } from "../core/resolve.ts";
import { expiryField, keyField, parseJsonField, redisAction, yesNo } from "./define.ts";
import { keyOf, listItemsOf, listOf, optionalNumberOf, wholeNumberOf } from "./input.ts";
import {
  deletedOutput,
  expiryOutput,
  findKeysOutput,
  incrementOutput,
  keyInfoOutput,
  setValueOutput,
  valueOutput,
} from "./outputs.ts";
import { redisSamples } from "./samples.ts";

const conditions = ["always", "if_missing", "if_exists"] as const;
const expiryModes = ["expire", "persist"] as const;
const scanBatch = "500";
const scanBudgetMs = 30_000;

function parsedValue(key: string, value: string): JsonValue {
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(
      `The value of ${key} is not valid JSON. Set Read as JSON to No to get it as text.`,
    );
  }
}

export const keyActions = {
  get_value: redisAction({
    label: "Get Value",
    description: "Read the value stored under a key.",
    keyPrefix: "redis_get",
    docs: { result: "{ key, value, exists }. value is null when the key does not exist." },
    output: valueOutput,
    sample: redisSamples.value,
    config: z.object({ key: z.json().default(""), parseJson: z.enum(yesNo).default("no") }),
    fields: [keyField, parseJsonField],
    plan: (config) => {
      const key = keyOf(config.key);
      return async (redis) => {
        const found = await redis.send("GET", key);
        const value =
          typeof found === "string" && config.parseJson === "yes" ? parsedValue(key, found) : found;
        return done({ key, value, exists: found !== null });
      };
    },
  }),
  set_value: redisAction({
    label: "Set Value",
    description: "Store a value under a key, with an optional expiry.",
    keyPrefix: "redis_set",
    docs: {
      result:
        "{ key, set }. set is false when the condition stopped the write, which is how to skip duplicates or take a lock.",
    },
    output: setValueOutput,
    sample: redisSamples.set,
    config: z.object({
      key: z.json().default(""),
      value: z.json().default(""),
      expiresInSeconds: z.json().default(""),
      condition: z.enum(conditions).default("always"),
    }),
    fields: [
      keyField,
      {
        kind: "textarea",
        name: "value",
        label: "Value",
        rows: 4,
        placeholder: "{{ nodes.http_1.body }}",
        help: "Objects and lists from expressions are stored as JSON.",
      },
      expiryField("Optional. The key is deleted after this many seconds."),
      {
        kind: "select",
        name: "condition",
        label: "Write",
        help: "Only if the key does not exist (NX) is how to skip duplicates or take a lock: set is true for the first run only.",
        options: [
          { value: "always", label: "Always" },
          { value: "if_missing", label: "Only if the key does not exist (NX)" },
          { value: "if_exists", label: "Only if the key already exists (XX)" },
        ],
      },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const seconds = optionalNumberOf(config.expiresInSeconds, {
        label: "Expires in seconds",
        min: 1,
      });
      const args = ["SET", key, textOf(config.value)];
      if (seconds !== null) args.push("EX", String(seconds));
      if (config.condition === "if_missing") args.push("NX");
      if (config.condition === "if_exists") args.push("XX");
      return async (redis) => done({ key, set: (await redis.send(...args)) !== null });
    },
  }),
  delete_keys: redisAction({
    label: "Delete Keys",
    description: "Delete one or more keys.",
    keyPrefix: "redis_delete",
    docs: { result: "{ deleted }, the number of keys that existed and were deleted." },
    output: deletedOutput,
    sample: redisSamples.deleted,
    config: z.object({ keys: z.json().default("") }),
    fields: [
      {
        kind: "textarea",
        name: "keys",
        label: "Keys",
        rows: 3,
        placeholder: "session:{{ trigger.body.id }}",
        help: "One key per line, or a list from another node.",
      },
    ],
    plan: async (config, context) => {
      const items = await listItemsOf(
        context,
        "keys",
        config.keys,
        "Enter at least one key to delete.",
      );
      const keys = items.map((key) => key.trim());
      return async (redis) => done({ deleted: await redis.send("DEL", ...keys) });
    },
  }),
  increment: redisAction({
    label: "Increment",
    description: "Add to or subtract from a counter.",
    keyPrefix: "redis_increment",
    docs: { result: "{ key, value }, the counter after the change." },
    output: incrementOutput,
    sample: redisSamples.increment,
    config: z.object({
      key: z.json().default(""),
      amount: z.json().default("1"),
      expiresInSeconds: z.json().default(""),
    }),
    fields: [
      keyField,
      {
        kind: "text",
        name: "amount",
        label: "Amount",
        placeholder: "1",
        help: "A whole number. Use a negative number to subtract.",
      },
      expiryField("Optional. Applied only when this node creates the key."),
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const amount = wholeNumberOf(config.amount, { label: "Amount" });
      const seconds = optionalNumberOf(config.expiresInSeconds, {
        label: "Expires in seconds",
        min: 1,
      });
      return async (redis) => {
        const start = seconds === null ? [] : [["SET", key, "0", "EX", String(seconds), "NX"]];
        const replies = await redis.pipeline([
          ["MULTI"],
          ...start,
          ["INCRBY", key, String(amount)],
          ["EXEC"],
        ]);
        return done({ key, value: listOf(replies.at(-1)!).at(-1)! });
      };
    },
  }),
  get_key_info: redisAction({
    label: "Get Key Info",
    description: "Check whether a key exists, its type and when it expires.",
    keyPrefix: "redis_key_info",
    docs: {
      result:
        "{ key, exists, type, expiresInSeconds }. type is null when the key does not exist, and expiresInSeconds is null when it does not expire.",
    },
    output: keyInfoOutput,
    sample: redisSamples.keyInfo,
    config: z.object({ key: z.json().default("") }),
    fields: [keyField],
    plan: (config) => {
      const key = keyOf(config.key);
      return async (redis) => {
        const [exists, type, ttl] = await redis.pipeline([
          ["EXISTS", key],
          ["TYPE", key],
          ["TTL", key],
        ]);
        return done({
          key,
          exists: exists === 1,
          type: type === "none" ? null : type!,
          expiresInSeconds: typeof ttl === "number" && ttl >= 0 ? ttl : null,
        });
      };
    },
  }),
  set_expiry: redisAction({
    label: "Set Expiry",
    description: "Change when a key expires, or keep it forever.",
    keyPrefix: "redis_expiry",
    docs: {
      result:
        "{ key, updated, expiresInSeconds }. updated is false when the key does not exist, or had no expiry to remove.",
    },
    output: expiryOutput,
    sample: redisSamples.expiry,
    config: z.object({
      key: z.json().default(""),
      mode: z.enum(expiryModes).default("expire"),
      expiresInSeconds: z.json().default(""),
    }),
    fields: [
      keyField,
      {
        kind: "select",
        name: "mode",
        label: "Change",
        options: [
          { value: "expire", label: "Set an expiry" },
          { value: "persist", label: "Remove the expiry" },
        ],
      },
      {
        ...expiryField("The key is deleted after this many seconds."),
        showWhen: { field: "mode", equals: ["expire"] },
      },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const seconds =
        config.mode === "expire"
          ? wholeNumberOf(config.expiresInSeconds, { label: "Expires in seconds", min: 1 })
          : null;
      return async (redis) => {
        const changed =
          seconds === null
            ? await redis.send("PERSIST", key)
            : await redis.send("EXPIRE", key, String(seconds));
        return done({ key, updated: changed === 1, expiresInSeconds: seconds });
      };
    },
  }),
  find_keys: redisAction({
    label: "Find Keys",
    description: "List the keys that match a pattern.",
    keyPrefix: "redis_find",
    docs: { result: "{ keys, count }. Keys come back in no particular order." },
    output: findKeysOutput,
    sample: redisSamples.keys,
    config: z.object({ pattern: z.json().default("*"), limit: z.json().default("100") }),
    fields: [
      {
        kind: "text",
        name: "pattern",
        label: "Pattern",
        placeholder: "user:*",
        help: "Use * for any text and ? for one character.",
      },
      {
        kind: "text",
        name: "limit",
        label: "Most keys",
        placeholder: "100",
        help: "From 1 to 10000.",
      },
    ],
    plan: (config) => {
      const pattern = textOf(config.pattern) || "*";
      const limit =
        optionalNumberOf(config.limit, { label: "Most keys", min: 1, max: 10_000 }) ?? 100;
      return async (redis) => {
        const deadline = Date.now() + scanBudgetMs;
        const keys = new Set<JsonValue>();
        let cursor = "0";
        do {
          if (Date.now() > deadline) {
            throw new Error(
              "Searching the keys took longer than 30 seconds. Lower Most keys, or keep fewer keys in this database.",
            );
          }
          const [next, batch] = listOf(
            await redis.send("SCAN", cursor, "MATCH", pattern, "COUNT", scanBatch),
          );
          cursor = textOf(next ?? "0");
          for (const key of listOf(batch ?? null)) {
            if (keys.size < limit) keys.add(key);
          }
        } while (cursor !== "0" && keys.size < limit);
        return done({ keys: [...keys], count: keys.size });
      };
    },
  }),
};
