import type { RedisClient } from "./client.ts";
import { fieldsOf, listOf } from "./input.ts";
import { popScript, reclaimScript, takeScript } from "./scripts.ts";

const maxPoppedBytes = 4 * 1024 * 1024;
export const idleConsumerMs = 60 * 60 * 1000;

type ListEnd = "start" | "end";

const popCommandOf = (end: ListEnd) => (end === "start" ? "LPOP" : "RPOP");

export async function popItems(redis: RedisClient, key: string, end: ListEnd, count: number) {
  const reply = await redis.send(
    "EVAL",
    popScript,
    "1",
    key,
    String(count),
    String(maxPoppedBytes),
    popCommandOf(end),
  );
  return listOf(reply) as string[];
}

// A Redis Cluster only runs a script whose keys share a hash tag, so the holding keys borrow the list's.
// No consumer names the holding keys that every trigger on a list once shared.
export function holdingKeysOf(key: string, consumer = "") {
  const base = /\{[^}]+\}/.test(key) ? key : `{${key}}`;
  const shared = `${base}:chainos:pending`;
  const items = consumer ? `${shared}:${consumer}` : shared;
  return { items, batch: `${items}:batch`, consumers: `${shared}:consumers` };
}

async function reclaimIdleItems(
  redis: RedisClient,
  input: { key: string; end: ListEnd; consumer: string; savedBatch: string; now: number },
) {
  const shared = holdingKeysOf(input.key);
  const [seen, sharedCount] = await redis.pipeline([
    ["HGETALL", shared.consumers],
    ["LLEN", shared.items],
  ]);
  const cutoff = input.now - idleConsumerMs;
  const idle = Object.entries(fieldsOf(seen ?? null))
    .filter(([consumer, at]) => consumer !== input.consumer && Number(at) <= cutoff)
    .map(([consumer]) => consumer);
  if (Number(sharedCount) > 0) idle.push("");
  for (const consumer of idle) {
    const holding = holdingKeysOf(input.key, consumer);
    await redis.send(
      "EVAL",
      reclaimScript,
      "4",
      input.key,
      holding.items,
      holding.batch,
      holding.consumers,
      consumer,
      String(cutoff),
      input.end === "start" ? "LPUSH" : "RPUSH",
      input.savedBatch,
    );
  }
}

export async function takeItems(
  redis: RedisClient,
  input: {
    key: string;
    end: ListEnd;
    count: number;
    consumer: string;
    savedBatch: string;
    nextBatch: string;
  },
) {
  const now = Date.now();
  await reclaimIdleItems(redis, { ...input, now });
  const holding = holdingKeysOf(input.key, input.consumer);
  const [batch, items] = listOf(
    await redis.send(
      "EVAL",
      takeScript,
      "4",
      input.key,
      holding.items,
      holding.batch,
      holding.consumers,
      String(input.count),
      String(maxPoppedBytes),
      popCommandOf(input.end),
      input.savedBatch,
      input.nextBatch,
      input.consumer,
      String(now),
    ),
  );
  return { batch: String(batch ?? ""), items: listOf(items ?? null) as string[] };
}
