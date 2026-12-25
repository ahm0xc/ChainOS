import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { FieldSpec } from "../contract.ts";
import { done } from "../core/resolve.ts";
import { keyField, redisAction } from "./define.ts";
import {
  fieldArgsOf,
  fieldsOf,
  keyOf,
  listItemsOf,
  listOf,
  optionalNumberOf,
  requireText,
  scoreOf,
} from "./input.ts";
import { popItems } from "./list.ts";
import {
  addToSetOutput,
  addedOutput,
  hashOutput,
  itemsOutput,
  lengthOutput,
  removedOutput,
  setMembersOutput,
  sortedAddOutput,
  sortedRangeOutput,
} from "./outputs.ts";
import { redisSamples } from "./samples.ts";

const ends = ["start", "end"] as const;
const scoreModes = ["set", "increment"] as const;
const orders = ["descending", "ascending"] as const;

const pairsSchema = z.array(z.object({ key: z.string(), value: z.json() })).default([]);

const pairsField: FieldSpec = {
  kind: "pairs",
  name: "fields",
  label: "Fields",
  keyPlaceholder: "name",
  valuePlaceholder: "Ada",
};

function valuesField(label: string, help: string): FieldSpec {
  return { kind: "textarea", name: "values", label, rows: 3, help };
}

const valuesHelp =
  "One per line, or a list from another node. Objects from expressions are stored as JSON.";

const endOptions = [
  { value: "start", label: "Start (left)" },
  { value: "end", label: "End (right)" },
];

function scoredMembersOf(reply: JsonValue) {
  const flat = listOf(reply);
  return Array.from({ length: flat.length / 2 }, (_, index) => {
    const score = Number(flat[index * 2 + 1]);
    return { member: flat[index * 2]!, score: Number.isFinite(score) ? score : null };
  });
}

export const collectionActions = {
  get_hash: redisAction({
    label: "Get Hash",
    description: "Read all or some fields of a hash.",
    keyPrefix: "redis_hash",
    docs: {
      result:
        "{ key, fields, exists }. fields is an object. A field you ask for that the hash does not have is null.",
    },
    output: hashOutput,
    sample: redisSamples.hash,
    config: z.object({ key: z.json().default(""), fieldNames: z.json().default("") }),
    fields: [
      keyField,
      {
        kind: "textarea",
        name: "fieldNames",
        label: "Only these fields",
        rows: 3,
        help: "Optional. One field name per line. All fields when empty.",
      },
    ],
    plan: async (config, context) => {
      const key = keyOf(config.key);
      const items = textOf(config.fieldNames).trim()
        ? await listItemsOf(context, "fieldNames", config.fieldNames, "Enter a field name.")
        : [];
      const names = items.map((name) => name.trim());
      return async (redis) => {
        if (names.length === 0) {
          const fields = fieldsOf(await redis.send("HGETALL", key));
          return done({ key, fields, exists: Object.keys(fields).length > 0 });
        }
        const [values, exists] = await redis.pipeline([
          ["HMGET", key, ...names],
          ["EXISTS", key],
        ]);
        const found = listOf(values!);
        const fields = Object.fromEntries(names.map((name, index) => [name, found[index] ?? null]));
        return done({ key, fields, exists: exists === 1 });
      };
    },
  }),
  set_hash_fields: redisAction({
    label: "Set Hash Fields",
    description: "Write fields to a hash, creating it if needed.",
    keyPrefix: "redis_hash_set",
    docs: { result: "{ key, added }, the number of fields that did not exist before." },
    output: addedOutput,
    sample: redisSamples.added,
    config: z.object({ key: z.json().default(""), fields: pairsSchema }),
    fields: [keyField, pairsField],
    plan: (config) => {
      const key = keyOf(config.key);
      const args = fieldArgsOf(config.fields);
      return async (redis) => done({ key, added: await redis.send("HSET", key, ...args) });
    },
  }),
  delete_hash_fields: redisAction({
    label: "Delete Hash Fields",
    description: "Remove fields from a hash.",
    keyPrefix: "redis_hash_delete",
    docs: { result: "{ key, removed }, the number of fields that were removed." },
    output: removedOutput,
    sample: redisSamples.removed,
    config: z.object({ key: z.json().default(""), fieldNames: z.json().default("") }),
    fields: [
      keyField,
      {
        kind: "textarea",
        name: "fieldNames",
        label: "Fields",
        rows: 3,
        help: "One field name per line, or a list from another node.",
      },
    ],
    plan: async (config, context) => {
      const key = keyOf(config.key);
      const names = await listItemsOf(
        context,
        "fieldNames",
        config.fieldNames,
        "Enter at least one field name.",
      );
      return async (redis) => done({ key, removed: await redis.send("HDEL", key, ...names) });
    },
  }),
  push_to_list: redisAction({
    label: "Push to List",
    description: "Add items to a list, such as jobs to a queue.",
    keyPrefix: "redis_push",
    docs: { result: "{ key, length }, the number of items in the list afterwards." },
    output: lengthOutput,
    sample: redisSamples.length,
    config: z.object({
      key: z.json().default(""),
      values: z.json().default(""),
      end: z.enum(ends).default("end"),
      maxLength: z.json().default(""),
    }),
    fields: [
      keyField,
      valuesField("Values", valuesHelp),
      { kind: "select", name: "end", label: "Add at", options: endOptions },
      {
        kind: "text",
        name: "maxLength",
        label: "Most items",
        help: "Optional. Items at the other end are dropped once the list is longer than this.",
      },
    ],
    plan: async (config, context) => {
      const key = keyOf(config.key);
      const values = await listItemsOf(
        context,
        "values",
        config.values,
        "Enter at least one value to add.",
      );
      const maxLength = optionalNumberOf(config.maxLength, { label: "Most items", min: 1 });
      const push = [config.end === "start" ? "LPUSH" : "RPUSH", key, ...values];
      return async (redis) => {
        if (maxLength === null) return done({ key, length: await redis.send(...push) });
        const range =
          config.end === "start" ? ["0", String(maxLength - 1)] : [String(-maxLength), "-1"];
        const replies = await redis.pipeline([["MULTI"], push, ["LTRIM", key, ...range], ["EXEC"]]);
        const [length] = listOf(replies[3]!);
        return done({ key, length: Math.min(Number(length), maxLength) });
      };
    },
  }),
  pop_from_list: redisAction({
    label: "Pop from List",
    description: "Take items off a list and return them.",
    keyPrefix: "redis_pop",
    docs: {
      result:
        "{ key, items, count }. The items are removed from the list. A call returns at most 4 MB of items.",
    },
    output: itemsOutput,
    sample: redisSamples.items,
    config: z.object({
      key: z.json().default(""),
      end: z.enum(ends).default("start"),
      count: z.json().default("1"),
    }),
    fields: [
      keyField,
      { kind: "select", name: "end", label: "Take from", options: endOptions },
      {
        kind: "text",
        name: "count",
        label: "How many",
        placeholder: "1",
        help: "From 1 to 1000.",
      },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const count = optionalNumberOf(config.count, { label: "How many", min: 1, max: 1000 }) ?? 1;
      return async (redis) => {
        const items = await popItems(redis, key, config.end, count);
        return done({ key, items, count: items.length });
      };
    },
  }),
  get_list_items: redisAction({
    label: "Get List Items",
    description: "Read items from a list without removing them.",
    keyPrefix: "redis_list",
    docs: { result: "{ key, items, count }." },
    output: itemsOutput,
    sample: redisSamples.items,
    config: z.object({
      key: z.json().default(""),
      start: z.json().default("0"),
      stop: z.json().default("99"),
    }),
    fields: [
      keyField,
      {
        kind: "text",
        name: "start",
        label: "From position",
        placeholder: "0",
        help: "0 is the first item. Negative numbers count from the end.",
      },
      {
        kind: "text",
        name: "stop",
        label: "To position",
        placeholder: "99",
        help: "This item is included. -1 is the last item.",
      },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const start = optionalNumberOf(config.start, { label: "From position" }) ?? 0;
      const stop = optionalNumberOf(config.stop, { label: "To position" }) ?? 99;
      return async (redis) => {
        const items = listOf(await redis.send("LRANGE", key, String(start), String(stop)));
        return done({ key, items, count: items.length });
      };
    },
  }),
  add_to_set: redisAction({
    label: "Add to Set",
    description: "Add members to a set, and learn whether they are new.",
    keyPrefix: "redis_set_add",
    docs: {
      result:
        "{ key, added, isNew }. isNew is true when at least one member was not in the set yet, which answers whether something has been seen before.",
    },
    output: addToSetOutput,
    sample: redisSamples.addedToSet,
    config: z.object({ key: z.json().default(""), values: z.json().default("") }),
    fields: [keyField, valuesField("Members", valuesHelp)],
    plan: async (config, context) => {
      const key = keyOf(config.key);
      const members = await listItemsOf(
        context,
        "values",
        config.values,
        "Enter at least one member to add.",
      );
      return async (redis) => {
        const added = Number(await redis.send("SADD", key, ...members));
        return done({ key, added, isNew: added > 0 });
      };
    },
  }),
  remove_from_set: redisAction({
    label: "Remove from Set",
    description: "Remove members from a set.",
    keyPrefix: "redis_set_remove",
    docs: { result: "{ key, removed }, the number of members that were removed." },
    output: removedOutput,
    sample: redisSamples.removed,
    config: z.object({ key: z.json().default(""), values: z.json().default("") }),
    fields: [keyField, valuesField("Members", valuesHelp)],
    plan: async (config, context) => {
      const key = keyOf(config.key);
      const members = await listItemsOf(
        context,
        "values",
        config.values,
        "Enter at least one member to remove.",
      );
      return async (redis) => done({ key, removed: await redis.send("SREM", key, ...members) });
    },
  }),
  get_set_members: redisAction({
    label: "Get Set Members",
    description: "List a set, and check whether it holds a member.",
    keyPrefix: "redis_set_members",
    docs: {
      result: "{ key, members, count, isMember }. isMember is null when no member is checked.",
    },
    output: setMembersOutput,
    sample: redisSamples.members,
    config: z.object({ key: z.json().default(""), member: z.json().default("") }),
    fields: [
      keyField,
      { kind: "text", name: "member", label: "Member to check", help: "Optional." },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const member = textOf(config.member);
      return async (redis) => {
        const commands = [["SMEMBERS", key]];
        if (member) commands.push(["SISMEMBER", key, member]);
        const [reply, isMember] = await redis.pipeline(commands);
        const members: JsonValue[] = listOf(reply!);
        return done({
          key,
          members,
          count: members.length,
          isMember: member ? isMember === 1 : null,
        });
      };
    },
  }),
  add_to_sorted_set: redisAction({
    label: "Add to Sorted Set",
    description: "Set or raise the score of a member, such as on a leaderboard.",
    keyPrefix: "redis_score",
    docs: {
      result:
        "{ key, member, score, added }. score is the member's score afterwards. added says whether the member is new, and is null when adding to the score.",
    },
    output: sortedAddOutput,
    sample: redisSamples.scored,
    config: z.object({
      key: z.json().default(""),
      member: z.json().default(""),
      score: z.json().default("1"),
      mode: z.enum(scoreModes).default("set"),
    }),
    fields: [
      keyField,
      { kind: "text", name: "member", label: "Member", placeholder: "{{ trigger.body.user }}" },
      { kind: "text", name: "score", label: "Score", placeholder: "1" },
      {
        kind: "select",
        name: "mode",
        label: "Score is",
        options: [
          { value: "set", label: "The new score" },
          { value: "increment", label: "Added to the current score" },
        ],
      },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const member = requireText(config.member, "Enter a member.");
      const score = scoreOf(config.score);
      return async (redis) => {
        if (config.mode === "increment") {
          const total = await redis.send("ZINCRBY", key, String(score), member);
          return done({ key, member, score: Number(total), added: null });
        }
        const added = await redis.send("ZADD", key, String(score), member);
        return done({ key, member, score, added: added === 1 });
      };
    },
  }),
  get_sorted_set_range: redisAction({
    label: "Get Sorted Set Range",
    description: "Read the top or bottom members of a sorted set.",
    keyPrefix: "redis_ranking",
    docs: { result: "{ key, items, count }. Each item is { member, score }." },
    output: sortedRangeOutput,
    sample: redisSamples.ranking,
    config: z.object({
      key: z.json().default(""),
      order: z.enum(orders).default("descending"),
      limit: z.json().default("10"),
    }),
    fields: [
      keyField,
      {
        kind: "select",
        name: "order",
        label: "Order",
        options: [
          { value: "descending", label: "Highest score first" },
          { value: "ascending", label: "Lowest score first" },
        ],
      },
      {
        kind: "text",
        name: "limit",
        label: "Most members",
        placeholder: "10",
        help: "From 1 to 1000.",
      },
    ],
    plan: (config) => {
      const key = keyOf(config.key);
      const limit =
        optionalNumberOf(config.limit, { label: "Most members", min: 1, max: 1000 }) ?? 10;
      const command = config.order === "descending" ? "ZREVRANGE" : "ZRANGE";
      return async (redis) => {
        const reply = await redis.send(command, key, "0", String(limit - 1), "WITHSCORES");
        const items = scoredMembersOf(reply);
        return done({ key, items, count: items.length });
      };
    },
  }),
  remove_from_sorted_set: redisAction({
    label: "Remove from Sorted Set",
    description: "Remove members from a sorted set.",
    keyPrefix: "redis_unscore",
    docs: { result: "{ key, removed }, the number of members that were removed." },
    output: removedOutput,
    sample: redisSamples.removed,
    config: z.object({ key: z.json().default(""), values: z.json().default("") }),
    fields: [keyField, valuesField("Members", "One per line, or a list from another node.")],
    plan: async (config, context) => {
      const key = keyOf(config.key);
      const members = await listItemsOf(
        context,
        "values",
        config.values,
        "Enter at least one member to remove.",
      );
      return async (redis) => done({ key, removed: await redis.send("ZREM", key, ...members) });
    },
  }),
};
