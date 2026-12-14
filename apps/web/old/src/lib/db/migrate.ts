import { migrate } from "drizzle-orm/libsql/migrator";

import { env } from "~/env";

import { db } from "./index";

export async function applyMigrations() {
  if (env.AUTO_MIGRATE !== "true") return;
  try {
    await migrate(db, { migrationsFolder: env.MIGRATIONS_DIR });
  } catch (error) {
    console.error("Could not apply database migrations", error);
    process.exit(1);
  }
}
