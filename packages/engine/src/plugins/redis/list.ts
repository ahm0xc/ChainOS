import type { RedisClient } from "./client.ts";
import { listOf } from "./input.ts";
import { popScript, takeScript } from "./scripts.ts";

const maxPoppedBytes = 4 * 1024 * 1024;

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
export function holdingKeysOf(key: string) {
  const base = /\{[^}]+\}/.test(key) ? key : `{${key}}`;
  return { items: `${base}:chainos:pending`, batch: `${base}:chainos:pending:batch` };
}

export async function takeItems(
  redis: RedisClient,
  input: { key: string; end: ListEnd; count: number; savedBatch: string; nextBatch: string },
) {
  const holding = holdingKeysOf(input.key);
  const [batch, items] = listOf(
    await redis.send(
      "EVAL",
      takeScript,
      "3",
      input.key,
      holding.items,
      holding.batch,
      String(input.count),
      String(maxPoppedBytes),
      popCommandOf(input.end),
      input.savedBatch,
      input.nextBatch,
    ),
  );
  return { batch: String(batch ?? ""), items: listOf(items ?? null) as string[] };
}
