export type BlobContent = Uint8Array | ReadableStream<Uint8Array>;

export type StoredRun = { projectId: string; runId: string };

export type BlobStore = {
  write: (key: string, content: BlobContent) => Promise<number>;
  read: (key: string) => Promise<ReadableStream<Uint8Array> | null>;
  remove: (key: string) => Promise<void>;
  signedUrl?: (key: string, mimeType: string) => Promise<string>;
  deleteRun: (run: StoredRun) => Promise<void>;
  listRuns: () => Promise<StoredRun[]>;
};

export const avatarFolder = "avatars";

export function runPrefixOf(run: StoredRun) {
  return `${run.projectId}/${run.runId}`;
}
