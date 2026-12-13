import type { FileStore, StoredFile } from "@repo/engine";

import { uuidv7 } from "~/lib/id";

import type { BlobStore, StoredRun } from "./blob-store";

export type ActiveStore = { mode: string; store: BlobStore };

const idPattern = /^([a-z0-9]+):([\w-]+)\/([\w-]+)\/([\w-]+)$/;

function goneMessage(file: StoredFile) {
  return `The content of ${file.name || "this file"} is no longer available. A file can only be used during the run that made it.`;
}

export function createRunFileStore(active: ActiveStore, owner: StoredRun): FileStore {
  return {
    async write({ name, mimeType, content }) {
      const key = `${owner.projectId}/${owner.runId}/${uuidv7()}`;
      const size = await active.store.write(key, content);
      return { id: `${active.mode}:${key}`, name, mimeType, size };
    },
    async read(file) {
      const [, mode, projectId, runId, fileId] = idPattern.exec(file.id) ?? [];
      if (mode !== active.mode || projectId !== owner.projectId || runId !== owner.runId) {
        throw new Error(goneMessage(file));
      }
      const stream = await active.store.read(`${projectId}/${runId}/${fileId}`);
      if (!stream) throw new Error(goneMessage(file));
      return stream;
    },
  };
}
