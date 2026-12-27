import { statSync } from "node:fs";

import { migrate } from "drizzle-orm/libsql/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";

import { env } from "~/env";

import { db } from "./index";
import {
  backupsFolder,
  compareMigrations,
  listBackups,
  localDatabaseFile,
  prepareBackup,
  pruneBackups,
  readRecordedVersion,
  recordVersion,
} from "./upgrade-backups";

const migrationsTable = "__drizzle_migrations";
const rollbackGuide = "https://docs.chainos.run/self-hosted/upgrading/#roll-back";
const currentVersion = typeof __CHAINOS_VERSION__ === "string" ? __CHAINOS_VERSION__ : "dev";

async function appliedMigrations() {
  const tables = await db.$client.execute({
    sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
    args: [migrationsTable],
  });
  if (tables.rows.length === 0) return [];
  const applied = await db.$client.execute(`SELECT * FROM ${migrationsTable}`);
  return applied.rows.map((row) => ({
    name: typeof row.name === "string" ? row.name : null,
    hash: String(row.hash),
  }));
}

function newerDatabaseMessage(databaseFile: string | null) {
  const lines = [
    `This database was changed by a newer ChainOS than ${currentVersion}, so this version will not start on it.`,
  ];
  if (databaseFile) {
    const recorded = readRecordedVersion(databaseFile);
    if (recorded !== "unknown" && recorded !== currentVersion)
      lines.push(`It was last used by ChainOS ${recorded}.`);
    const backup = listBackups(databaseFile)[0];
    if (backup) {
      lines.push(
        `The newest backup made before an upgrade is ${backup.name} in ${backupsFolder(databaseFile)}.`,
      );
    }
  }
  lines.push(
    `Install the newer version again, or restore a backup from before the upgrade: ${rollbackGuide}`,
    "To start anyway, set ALLOW_NEWER_DATABASE=true.",
  );
  return lines.join("\n");
}

async function backUp(databaseFile: string) {
  const target = prepareBackup(databaseFile, readRecordedVersion(databaseFile), new Date());
  try {
    await db.$client.execute(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
    if (statSync(target).size === 0) throw new Error("The backup file is empty.");
  } catch (error) {
    throw new Error(
      `Could not back up the database to ${target} before upgrading it. Free up disk space, or set UPGRADE_BACKUPS=0 to upgrade without a backup.`,
      { cause: error },
    );
  }
  console.log(`Backed up the database to ${target} before upgrading it.`);
}

export async function applyMigrations() {
  if (env.AUTO_MIGRATE !== "true") return;
  try {
    const databaseFile = localDatabaseFile(env.DATABASE_URL);
    const bundled = readMigrationFiles({ migrationsFolder: env.MIGRATIONS_DIR });
    const applied = await appliedMigrations();
    const { pending, unknown } = compareMigrations(bundled, applied);

    if (unknown > 0 && env.ALLOW_NEWER_DATABASE !== "true") {
      console.error(newerDatabaseMessage(databaseFile));
      process.exit(1);
    }

    const backsUp =
      databaseFile !== null && applied.length > 0 && pending > 0 && env.UPGRADE_BACKUPS > 0;
    if (backsUp) await backUp(databaseFile);

    await migrate(db, { migrationsFolder: env.MIGRATIONS_DIR });

    if (databaseFile) {
      if (backsUp) pruneBackups(databaseFile, env.UPGRADE_BACKUPS);
      recordVersion(databaseFile, currentVersion);
    }
  } catch (error) {
    console.error("Could not apply database migrations", error);
    process.exit(1);
  }
}
