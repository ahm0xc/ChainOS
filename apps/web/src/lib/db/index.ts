import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import { env } from "~/env";

import { authRelations } from "./auth-schema";
import { relations } from "./relations";
import { takeTurns } from "./take-turns";

const isLocalFile = env.DATABASE_URL.startsWith("file:");

const client = createClient({
  url: env.DATABASE_URL,
  authToken: env.DATABASE_AUTH_TOKEN,
  timeout: 5000,
});

if (isLocalFile) {
  void client.execute("PRAGMA journal_mode = WAL").catch(() => undefined);
}

export const db = drizzle({
  client: isLocalFile ? takeTurns(client) : client,
  relations: { ...relations, ...authRelations },
});
