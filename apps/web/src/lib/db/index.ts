import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import { env } from "~/env";

import { authRelations } from "./auth-schema";
import { relations } from "./relations";

const isLocalFile = env.TURSO_DATABASE_URL.startsWith("file:");

const client = createClient({
  url: env.TURSO_DATABASE_URL,
  authToken: env.TURSO_AUTH_TOKEN,
  timeout: 5000,
});

if (isLocalFile) {
  void client.execute("PRAGMA journal_mode = WAL").catch(() => undefined);
}

export const db = drizzle({ client, relations: { ...relations, ...authRelations } });
