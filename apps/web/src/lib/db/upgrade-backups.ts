import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

const backupPattern = /^chainos-(\d{8}T\d{6}Z)-from-(.+)\.db$/;

export type UpgradeBackup = { name: string; version: string };

type Migration = { name?: string | null; hash: string };

export function localDatabaseFile(databaseUrl: string) {
  if (!databaseUrl.startsWith("file:")) return null;
  const path = databaseUrl.slice("file:".length).split("?")[0].replace(/^\/\//, "");
  if (!path || path === ":memory:") return null;
  return isAbsolute(path) ? path : resolve(path);
}

export function backupsFolder(databaseFile: string) {
  return join(dirname(databaseFile), "backups");
}

function versionFile(databaseFile: string) {
  return join(dirname(databaseFile), "chainos.version");
}

function fileSafe(version: string) {
  return version.replace(/[^0-9A-Za-z.-]/g, "") || "unknown";
}

export function readRecordedVersion(databaseFile: string) {
  try {
    return fileSafe(readFileSync(versionFile(databaseFile), "utf8").trim());
  } catch {
    return "unknown";
  }
}

export function recordVersion(databaseFile: string, version: string) {
  writeFileSync(versionFile(databaseFile), `${fileSafe(version)}\n`);
}

export function backupName(version: string, at: Date) {
  const stamp = at
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
  return `chainos-${stamp}-from-${fileSafe(version)}.db`;
}

export function listBackups(databaseFile: string): UpgradeBackup[] {
  const folder = backupsFolder(databaseFile);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .flatMap((name) => {
      const match = backupPattern.exec(name);
      return match ? [{ name, version: match[2] }] : [];
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

export function pruneBackups(databaseFile: string, keep: number) {
  for (const backup of listBackups(databaseFile).slice(keep)) {
    rmSync(join(backupsFolder(databaseFile), backup.name), { force: true });
  }
}

export function prepareBackup(databaseFile: string, version: string, at: Date) {
  const folder = backupsFolder(databaseFile);
  mkdirSync(folder, { recursive: true });
  const target = join(folder, backupName(version, at));
  rmSync(target, { force: true });
  return target;
}

export function compareMigrations(bundled: Migration[], applied: Migration[]) {
  const matches = (known: Migration[], migration: Migration) =>
    known.some(
      (other) =>
        (!!migration.name && other.name === migration.name) || other.hash === migration.hash,
    );
  return {
    pending: bundled.filter((migration) => !matches(applied, migration)).length,
    unknown: applied.filter((migration) => !matches(bundled, migration)).length,
  };
}
