import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { integer, sqliteTable } from "drizzle-orm/sqlite-core";
import * as fc from "fast-check";

import { takeTurns } from "./take-turns";

const directory = mkdtempSync(join(tmpdir(), "chainos-turns-"));
const client = createClient({ url: `file:${join(directory, "test.db")}`, timeout: 200 });
const db = drizzle({ client: takeTurns(client) });
const counter = sqliteTable("counter", {
  id: integer("id").primaryKey(),
  value: integer("value").notNull(),
});

await client.execute("pragma journal_mode = wal");
await client.execute("create table counter (id integer primary key, value integer not null)");

beforeEach(async () => {
  await client.execute("insert or replace into counter values (1, 0), (2, 0)");
});

afterAll(() => {
  client.close();
  rmSync(directory, { recursive: true, force: true });
});

const increment = { value: sql`${counter.value} + 1` };

async function pauses(amount: number) {
  for (let index = 0; index < amount; index++) await Promise.resolve();
}

test("writes and transactions that overlap all succeed, and count exactly once", async () => {
  const work = fc.record({
    kind: fc.constantFrom("write", "commit", "rollback"),
    delay: fc.nat(12),
    gap: fc.nat(12),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(work, { minLength: 2, maxLength: 12 }), async (items) => {
      await db.update(counter).set({ value: 0 });
      await Promise.all(
        items.map(async ({ kind, delay, gap }) => {
          await pauses(delay);
          if (kind === "write") {
            await db.update(counter).set(increment).where(eq(counter.id, 2)).returning();
            return;
          }
          const finished = db.transaction(async (tx) => {
            const [before] = await tx.select().from(counter).where(eq(counter.id, 1));
            await pauses(gap);
            await tx
              .update(counter)
              .set({ value: before!.value + 1 })
              .where(eq(counter.id, 1));
            if (kind === "rollback") throw new Error("undone");
          });
          if (kind === "rollback") expect(finished).rejects.toThrow("undone");
          await finished.catch(() => undefined);
        }),
      );
      const rows = await db.select().from(counter).orderBy(counter.id);
      expect(rows.map((row) => row.value)).toEqual([
        items.filter((item) => item.kind === "commit").length,
        items.filter((item) => item.kind === "write").length,
      ]);
    }),
    { numRuns: 200 },
  );
}, 30_000);

test("a transaction that cannot start lets the others go on", async () => {
  const turns = takeTurns({
    ...client,
    transaction: () => Promise.reject(new Error("locked")),
    execute: () => Promise.resolve("done"),
  } as unknown as typeof client);
  const refused = turns.transaction("write");
  const waiting = turns.execute("select 1");
  expect(refused).rejects.toThrow("locked");
  expect(await waiting).toBe("done" as never);
});
