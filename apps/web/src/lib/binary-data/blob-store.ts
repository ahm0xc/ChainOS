export type BlobContent = Uint8Array | ReadableStream<Uint8Array>;

export type StoredRun = { projectId: string; runId: string };

export type BlobStore = {
  write: (key: string, content: BlobContent) => Promise<number>;
  read: (key: string) => Promise<ReadableStream<Uint8Array> | null>;
  deleteRun: (run: StoredRun) => Promise<void>;
  listRuns: () => Promise<StoredRun[]>;
};

export function runPrefixOf(run: StoredRun) {
  return `${run.projectId}/${run.runId}`;
}
