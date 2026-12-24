import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "chainos-test-"));

// bun runs every test file in one process, so all of them share the database that is opened first.
// It is removed when the process ends, because another file may still be using it when one is done.
Object.assign(process.env, {
  DATABASE_URL: `file:${join(directory, "test.db")}`,
  AUTO_MIGRATE: "true",
  MIGRATIONS_DIR: join(import.meta.dir, "../../../drizzle"),
  BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
  BETTER_AUTH_URL: "http://localhost:5690",
  SCHEDULER: "external",
  UPDATE_CHECK: "false",
});

process.on("exit", () => rmSync(directory, { recursive: true, force: true }));
