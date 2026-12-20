import type { FileStore } from "@repo/engine";
import { eq } from "drizzle-orm";

import { db } from "~/lib/db";
import { run } from "~/lib/db/schema";
import { uuidPattern, uuidv7 } from "~/lib/id";
import { runnerState } from "~/lib/runner/state";

import { avatarFolder } from "./blob-store";
import type { StoredRun } from "./blob-store";
import { binaryDataConfig, s3Config } from "./config";
import { createFilesystemStore } from "./filesystem-store";
import { createRunFileStore } from "./run-file-store";
import type { ActiveStore } from "./run-file-store";
import { createS3Store } from "./s3-store";

const finished = ["success", "error", "canceled"];
const day = 24 * 60 * 60 * 1000;

let cached: ActiveStore | null = null;

export function activeStore(): ActiveStore | null {
  const { mode, directory } = binaryDataConfig();
  if (mode === "default") return null;
  cached ??= {
    mode,
    store: mode === "s3" ? createS3Store(s3Config()) : createFilesystemStore(directory),
  };
  return cached;
}

export function createRunFiles(owner: StoredRun): FileStore | undefined {
  if (binaryDataConfig().mode === "default") return undefined;
  const storeOf = () => createRunFileStore(activeStore()!, owner);
  return {
    write: async (input) => storeOf().write(input),
    read: async (file) => storeOf().read(file),
  };
}

export async function deleteRunFiles(owner: StoredRun) {
  await activeStore()?.store.deleteRun(owner);
}

function createdAtOf(runId: string) {
  return Number.parseInt(runId.replace(/-/g, "").slice(0, 12), 16);
}

// Files normally go when their run ends. This clears what a crash or a power cut left behind.
export async function sweepRunFiles() {
  const active = activeStore();
  if (!active) return;
  for (const stored of await active.store.listRuns()) {
    if (stored.projectId === avatarFolder) continue;
    if (!uuidPattern.test(stored.runId) || runnerState.active.has(stored.runId)) continue;
    const [row] = await db.select({ status: run.status }).from(run).where(eq(run.id, stored.runId));
    const isLeftover = row
      ? finished.includes(row.status)
      : Date.now() - createdAtOf(stored.runId) > day;
    if (isLeftover) await active.store.deleteRun(stored);
  }
}

export async function checkBinaryData() {
  const { mode } = binaryDataConfig();
  try {
    const active = activeStore();
    if (!active) return;
    const probe = { projectId: "check", runId: uuidv7() };
    const key = `${probe.projectId}/${probe.runId}/probe`;
    await active.store.write(key, new Uint8Array([1]));
    const stream = await active.store.read(key);
    await stream?.cancel();
    await active.store.deleteRun(probe);
    if (!stream) throw new Error("A file that was just written could not be read back.");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(
      `Files cannot be kept with BINARY_DATA_MODE=${mode}. ${reason} Nodes that handle files will fail until this is fixed.`,
    );
  }
}
