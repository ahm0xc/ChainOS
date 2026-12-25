import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import type { ConfigSchema, TriggerDefinition } from "../contract.ts";
import { withRedis } from "./client.ts";
import type { RedisClient } from "./client.ts";
import { parseJsonField, yesNo } from "./define.ts";
import { fieldsOf, jsonOr, keyOf, listOf } from "./input.ts";
import { takeItems } from "./list.ts";
import { keyChangedOutput, listItemOutput, streamEntryOutput } from "./outputs.ts";
import { replyTooLargeMessage } from "./resp.ts";
import { redisSamples } from "./samples.ts";
import { lastStreamIdScript, nextStreamIdScript } from "./scripts.ts";
import { addressOf } from "./url.ts";

const emptyStreamId = "0-0";

function serverOf(redis: RedisClient) {
  return `${addressOf(redis.connection)}/${redis.connection.database}`;
}

function savedOf(state: JsonValue) {
  return state && typeof state === "object" && !Array.isArray(state) ? state : null;
}

function idAfter(id: string) {
  const [time, sequence = "0"] = id.split("-");
  return `${time}-${BigInt(sequence) + 1n}`;
}

async function entriesAfter(redis: RedisClient, key: string, id: string, count: number) {
  const reply = await redis.send("XRANGE", key, idAfter(id), "+", "COUNT", String(count));
  return listOf(reply).map((entry) => {
    const [entryId, fields] = listOf(entry);
    return {
      id: String(entryId),
      stream: key,
      fields: fieldsOf(fields ?? null),
      tooLarge: false,
    };
  });
}

async function valueOf(redis: RedisClient, key: string) {
  const type = String(await redis.send("TYPE", key));
  if (type === "none") return { type, value: null };
  if (type === "string") return { type, value: await redis.send("GET", key) };
  if (type === "list") return { type, value: await redis.send("LRANGE", key, "0", "-1") };
  if (type === "set") {
    const members = listOf(await redis.send("SMEMBERS", key));
    return { type, value: members.map(String).sort() };
  }
  if (type === "hash") {
    const fields = fieldsOf(await redis.send("HGETALL", key));
    const sorted = Object.keys(fields)
      .sort()
      .map((name) => [name, fields[name]!] as const);
    return { type, value: Object.fromEntries(sorted) };
  }
  if (type === "zset") {
    const flat = listOf(await redis.send("ZRANGE", key, "0", "-1", "WITHSCORES"));
    const value = Array.from({ length: flat.length / 2 }, (_, index) => ({
      member: flat[index * 2]!,
      score: Number(flat[index * 2 + 1]),
    }));
    return { type, value };
  }
  throw new Error(
    `Key Changed cannot watch a ${type}. Use New Stream Entry for streams, or choose another key.`,
  );
}

async function digestOf(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Buffer.from(hash).toString("base64");
}

const keyConfig = z.object({ key: z.json().default("") });

const streamTrigger: TriggerDefinition<typeof keyConfig> = {
  kind: "poll",
  label: "New Stream Entry",
  description: "Start the workflow for each entry added to a stream.",
  keyPrefix: "redis_stream",
  docs: {
    result:
      "{ id, stream, fields, tooLarge }. An entry over 5 MB comes without its fields and with tooLarge set. The stream is checked every minute while the workflow is published and on. Entries stay in the stream, and ones added while the workflow is off are skipped.",
  },
  output: streamEntryOutput,
  sample: redisSamples.streamEntry,
  config: keyConfig,
  fields: [{ kind: "text", name: "key", label: "Stream", placeholder: "events" }],
  everyMinutes: () => 1,
  poll: async ({ config, installed, net, signal, state, limit }) => {
    const key = keyOf(config.key);
    const check = (count: number) =>
      withRedis(net, installed, signal, async (redis) => {
        const server = serverOf(redis);
        const saved = savedOf(state);
        if (saved?.server !== server || typeof saved.lastId !== "string") {
          const [last] = listOf(await redis.send("XREVRANGE", key, "+", "-", "COUNT", "1"));
          const lastId = last ? String(listOf(last)[0]) : emptyStreamId;
          return { items: [], state: { server, lastId } };
        }
        const items = await entriesAfter(redis, key, saved.lastId, count);
        return { items, state: { server, lastId: items.at(-1)?.id ?? saved.lastId } };
      });
    const isTooLarge = (error: unknown) =>
      error instanceof Error && error.message === replyTooLargeMessage;
    try {
      return await check(limit);
    } catch (error) {
      if (!isTooLarge(error)) throw error;
    }
    try {
      return await check(1);
    } catch (error) {
      if (!isTooLarge(error)) throw error;
    }
    return withRedis(net, installed, signal, async (redis) => {
      const server = serverOf(redis);
      const saved = savedOf(state);
      if (saved?.server !== server || typeof saved.lastId !== "string") {
        const last = await redis.send("EVAL", lastStreamIdScript, "1", key);
        return {
          items: [],
          state: { server, lastId: typeof last === "string" ? last : emptyStreamId },
        };
      }
      const id = await redis.send("EVAL", nextStreamIdScript, "1", key, idAfter(saved.lastId));
      if (typeof id !== "string") return { items: [], state: saved };
      return {
        items: [{ id, stream: key, fields: {}, tooLarge: true }],
        state: { server, lastId: id },
      };
    });
  },
};

const listConfig = z.object({
  key: z.json().default(""),
  end: z.enum(["start", "end"]).default("start"),
  parseJson: z.enum(yesNo).default("no"),
});

const listTrigger: TriggerDefinition<typeof listConfig> = {
  kind: "poll",
  label: "New List Item",
  description: "Take items off a list and start the workflow for each one.",
  keyPrefix: "redis_queue",
  docs: {
    result:
      "{ list, value }. Each item is removed from the list when it is picked up, and handed out again on the next check if its run could not be started. The list is checked every minute while the workflow is published and on, and items added while it is off wait in the list. Items held by a trigger that has not checked for an hour go back to the list.",
  },
  output: listItemOutput,
  sample: redisSamples.listItem,
  config: listConfig,
  fields: [
    {
      kind: "text",
      name: "key",
      label: "List",
      placeholder: "jobs",
      help: "Each item is removed from the list when it is picked up.",
    },
    {
      kind: "select",
      name: "end",
      label: "Take from",
      help: "Start gives oldest first when items are pushed to the end.",
      options: [
        { value: "start", label: "Start (left)" },
        { value: "end", label: "End (right)" },
      ],
    },
    parseJsonField,
  ],
  everyMinutes: () => 1,
  poll: async ({ config, installed, net, signal, state, limit }) => {
    const key = keyOf(config.key);
    return withRedis(net, installed, signal, async (redis) => {
      const saved = savedOf(state);
      const savedBatch = typeof saved?.batch === "string" ? saved.batch : "";
      const consumer = typeof saved?.consumer === "string" ? saved.consumer : "";
      if (!consumer) {
        await redis.send("LLEN", key);
        return { items: [], state: { consumer: crypto.randomUUID(), batch: savedBatch } };
      }
      const taken = await takeItems(redis, {
        key,
        end: config.end,
        count: limit,
        consumer,
        savedBatch,
        nextBatch: crypto.randomUUID(),
      });
      const items = taken.items.map((value) => ({
        list: key,
        value: config.parseJson === "yes" ? jsonOr(value) : value,
      }));
      return { items, state: { consumer, batch: taken.batch } };
    });
  },
};

const changedTrigger: TriggerDefinition<typeof keyConfig> = {
  kind: "poll",
  label: "Key Changed",
  description: "Start the workflow when the value of a key changes.",
  keyPrefix: "redis_changed",
  docs: {
    result:
      "{ key, value, exists, previousExists }. Fires when the key is created, changed or deleted. It is checked every minute, so several changes within a minute count as one.",
  },
  output: keyChangedOutput,
  sample: redisSamples.changed,
  config: keyConfig,
  fields: [{ kind: "text", name: "key", label: "Key", placeholder: "settings:banner" }],
  everyMinutes: () => 1,
  poll: async ({ config, installed, net, signal, state }) => {
    const key = keyOf(config.key);
    return withRedis(net, installed, signal, async (redis) => {
      const server = serverOf(redis);
      const { type, value } = await valueOf(redis, key);
      const exists = type !== "none";
      const digest = await digestOf(JSON.stringify([type, value]));
      const saved = savedOf(state);
      const changed = saved?.server === server && saved.digest !== digest;
      return {
        items: changed ? [{ key, value, exists, previousExists: saved.exists === true }] : [],
        state: { server, digest, exists },
      };
    });
  },
};

function connectionTrigger<TConfig extends ConfigSchema>(trigger: TriggerDefinition<TConfig>) {
  return { ...trigger, install: "connection" } as unknown as TriggerDefinition & {
    install: "connection";
  };
}

export const redisTriggers = {
  new_stream_entry: connectionTrigger(streamTrigger),
  new_list_item: connectionTrigger(listTrigger),
  key_changed: connectionTrigger(changedTrigger),
};
