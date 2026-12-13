import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readAll } from "@repo/engine";
import type { StoredFile } from "@repo/engine";

import { createFilesystemStore } from "./filesystem-store";
import { createRunFileStore } from "./run-file-store";

const root = await mkdtemp(join(tmpdir(), "chainos-files-"));
const store = createFilesystemStore(root);
const active = { mode: "filesystem", store };
const owner = { projectId: "project-a", runId: "run-1" };

afterAll(() => rm(root, { recursive: true, force: true }));

function patterned(length: number) {
  return Uint8Array.from({ length }, (_, index) => index % 251);
}

function streamOf(bytes: Uint8Array, pieceBytes: number) {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.subarray(offset, offset + pieceBytes));
      offset += pieceBytes;
    },
  });
}

describe("filesystem store", () => {
  test("writes bytes and streams, and reads them back", async () => {
    const files = createRunFileStore(active, owner);
    const small = await files.write({ name: "a.bin", mimeType: "a/b", content: patterned(10) });
    const bytes = patterned(3 * 1024 * 1024 + 7);
    const large = await files.write({
      name: "b.bin",
      mimeType: "a/b",
      content: streamOf(bytes, 64 * 1024),
    });
    expect(small).toMatchObject({ name: "a.bin", mimeType: "a/b", size: 10 });
    expect(small.id).toStartWith("filesystem:project-a/run-1/");
    expect(large.size).toBe(bytes.byteLength);
    expect(await readAll(await files.read(small))).toEqual(patterned(10));
    expect(await readAll(await files.read(large))).toEqual(bytes);
  });

  test("removes a partly written file when the content fails", async () => {
    const files = createRunFileStore(active, { projectId: "project-a", runId: "run-broken" });
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(patterned(1000));
        controller.error(new Error("the download stopped"));
      },
    });
    await expect(files.write({ name: "a.bin", mimeType: "a/b", content: broken })).rejects.toThrow(
      "the download stopped",
    );
    expect(await readdir(join(root, "project-a", "run-broken"))).toEqual([]);
  });

  test("lists runs and deletes the files of one run", async () => {
    const other = { projectId: "project-b", runId: "run-2" };
    const kept = await createRunFileStore(active, other).write({
      name: "kept.bin",
      mimeType: "a/b",
      content: patterned(5),
    });
    const runs = await store.listRuns();
    expect(runs).toContainEqual(owner);
    expect(runs).toContainEqual(other);
    await store.deleteRun(owner);
    expect(await store.listRuns()).not.toContainEqual(owner);
    expect(await readAll(await createRunFileStore(active, other).read(kept))).toEqual(patterned(5));
  });
});

describe("run file store", () => {
  const files = createRunFileStore(active, { projectId: "project-c", runId: "run-3" });
  const stolen = (id: string): StoredFile => ({ id, name: "a.bin", mimeType: "a/b", size: 1 });

  test("only reads files of its own run", async () => {
    const other = createRunFileStore(active, { projectId: "project-d", runId: "run-4" });
    const file = await other.write({ name: "secret.bin", mimeType: "a/b", content: patterned(4) });
    await expect(files.read(file)).rejects.toThrow("no longer available");
    const sameProject = createRunFileStore(active, { projectId: "project-c", runId: "run-9" });
    const earlier = await sameProject.write({
      name: "old.bin",
      mimeType: "a/b",
      content: patterned(4),
    });
    await expect(files.read(earlier)).rejects.toThrow("no longer available");
  });

  test("refuses ids that point outside the store", async () => {
    const mine = await files.write({ name: "a.bin", mimeType: "a/b", content: patterned(4) });
    const fileId = mine.id.split("/").at(-1);
    for (const id of [
      "filesystem:project-c/run-3/../../project-d",
      "filesystem:../../etc/passwd",
      "filesystem:project-c/run-3/sub/../file",
      `s3:project-c/run-3/${fileId}`,
      `project-c/run-3/${fileId}`,
      "",
    ]) {
      await expect(files.read(stolen(id))).rejects.toThrow("no longer available");
    }
  });

  test("says when a file is gone", async () => {
    await expect(
      files.read(stolen("filesystem:project-c/run-3/0190f0f0-0000-7000-8000-000000000000")),
    ).rejects.toThrow("The content of a.bin is no longer available");
  });
});
