import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  backupName,
  backupsFolder,
  compareMigrations,
  listBackups,
  localDatabaseFile,
  prepareBackup,
  pruneBackups,
  readRecordedVersion,
  recordVersion,
} from "./upgrade-backups";

function temporaryDatabase() {
  const directory = mkdtempSync(join(tmpdir(), "chainos-backups-"));
  process.on("exit", () => rmSync(directory, { recursive: true, force: true }));
  return join(directory, "chainos.db");
}

test("only a SQLite file has a path to back up", () => {
  expect(localDatabaseFile("file:/data/chainos.db")).toBe("/data/chainos.db");
  expect(localDatabaseFile("file:///data/chainos.db?mode=rwc")).toBe("/data/chainos.db");
  expect(localDatabaseFile("file:local.db")).toBe(resolve("local.db"));
  expect(localDatabaseFile("libsql://example.turso.io")).toBeNull();
  expect(localDatabaseFile("file::memory:")).toBeNull();
});

test("a backup is named after the time and the version it was made on", () => {
  const at = new Date("2026-12-27T10:15:30.123Z");
  expect(backupName("v0.1.35", at)).toBe("chainos-20261227T101530Z-from-v0.1.35.db");
  expect(backupName("../etc", at)).toBe("chainos-20261227T101530Z-from-..etc.db");
  expect(backupName("", at)).toBe("chainos-20261227T101530Z-from-unknown.db");
});

test("the version is unknown until one is recorded", () => {
  const databaseFile = temporaryDatabase();
  expect(readRecordedVersion(databaseFile)).toBe("unknown");
  recordVersion(databaseFile, "v0.2.0");
  expect(readRecordedVersion(databaseFile)).toBe("v0.2.0");
});

test("pruning keeps the newest backups and leaves other files alone", () => {
  const databaseFile = temporaryDatabase();
  for (const day of [1, 2, 3, 4]) {
    const target = prepareBackup(databaseFile, `v0.1.${day}`, new Date(Date.UTC(2026, 0, day)));
    writeFileSync(target, "backup");
  }
  writeFileSync(join(backupsFolder(databaseFile), "notes.txt"), "mine");

  expect(listBackups(databaseFile).map((backup) => backup.version)).toEqual([
    "v0.1.4",
    "v0.1.3",
    "v0.1.2",
    "v0.1.1",
  ]);

  pruneBackups(databaseFile, 2);

  expect(readdirSync(backupsFolder(databaseFile)).sort()).toEqual([
    "chainos-20260103T000000Z-from-v0.1.3.db",
    "chainos-20260104T000000Z-from-v0.1.4.db",
    "notes.txt",
  ]);
  expect(existsSync(databaseFile)).toBe(false);
});

test("migrations are matched by name, and by hash for rows without a name", () => {
  const bundled = [
    { name: "1_first", hash: "a" },
    { name: "2_second", hash: "b" },
    { name: "3_third", hash: "c" },
  ];
  expect(
    compareMigrations(bundled, [
      { name: "1_first", hash: "changed" },
      { name: null, hash: "b" },
    ]),
  ).toEqual({ pending: 1, unknown: 0 });
  expect(compareMigrations(bundled.slice(0, 2), bundled)).toEqual({ pending: 0, unknown: 1 });
  expect(compareMigrations(bundled, [])).toEqual({ pending: 3, unknown: 0 });
});
