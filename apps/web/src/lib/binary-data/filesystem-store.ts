import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

import { runPrefixOf } from "./blob-store";
import type { BlobStore, StoredRun } from "./blob-store";

function explained(error: unknown, root: string) {
  const code = error instanceof Error && "code" in error ? error.code : null;
  if (code === "ENOSPC") return new Error(`The disk that holds files (${root}) is full.`);
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
    return new Error(`ChainOS is not allowed to write files to ${root}.`);
  }
  return error;
}

// The global stream type and Node's own describe the same object, but TypeScript treats them as unrelated.
function nodeStreamOf(stream: ReadableStream<Uint8Array>) {
  return stream as unknown as NodeReadableStream<Uint8Array>;
}

async function foldersIn(path: string) {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

export function createFilesystemStore(root: string): BlobStore {
  const pathOf = (key: string) => join(root, ...key.split("/"));

  return {
    async write(key, content) {
      const path = pathOf(key);
      try {
        await mkdir(dirname(path), { recursive: true });
        if (content instanceof Uint8Array) await writeFile(path, content);
        else await pipeline(Readable.fromWeb(nodeStreamOf(content)), createWriteStream(path));
      } catch (error) {
        await rm(path, { force: true }).catch(() => undefined);
        throw explained(error, root);
      }
      return (await stat(path)).size;
    },
    async read(key) {
      const path = pathOf(key);
      const found = await stat(path).catch(() => null);
      if (!found?.isFile()) return null;
      return Readable.toWeb(createReadStream(path)) as unknown as ReadableStream<Uint8Array>;
    },
    async remove(key) {
      await rm(pathOf(key), { force: true });
    },
    async deleteRun(run) {
      await rm(pathOf(runPrefixOf(run)), { recursive: true, force: true });
    },
    async listRuns() {
      const runs: StoredRun[] = [];
      for (const projectId of await foldersIn(root)) {
        for (const runId of await foldersIn(join(root, projectId))) runs.push({ projectId, runId });
      }
      return runs;
    },
  };
}
