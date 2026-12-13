import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { defaultLimits } from "../types.ts";
import { createPluginFiles, createPluginHttp } from "./context.ts";
import { isFileValue, isInlineFile, limitStream, readAll, readChunks } from "./files.ts";
import type { FileStore, StoredFile } from "./files.ts";

let server: ReturnType<typeof Bun.serve>;

const megabyte = 1024 * 1024;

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

function memoryStore() {
  const saved = new Map<string, Uint8Array>();
  const store: FileStore = {
    async write({ name, mimeType, content }) {
      const bytes = content instanceof Uint8Array ? content : await readAll(content);
      const id = `test:${saved.size + 1}`;
      saved.set(id, bytes);
      return { id, name, mimeType, size: bytes.byteLength };
    },
    async read(file) {
      const bytes = saved.get(file.id);
      if (!bytes) throw new Error("missing");
      return streamOf(bytes, 1000);
    },
  };
  return { store, saved };
}

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const size = Number(url.searchParams.get("size") ?? 0);
      if (url.pathname === "/sized") {
        return new Response(patterned(size), { headers: { "Content-Type": "image/png" } });
      }
      if (url.pathname === "/stream") return new Response(streamOf(patterned(size), 64 * 1024));
      return Response.json({ error: "nope" }, { status: 404 });
    },
  });
});

afterAll(() => server.stop(true));

function httpOf(store?: FileStore, maxFileBytes = defaultLimits.maxFileBytes) {
  return createPluginHttp({
    pluginName: "Test",
    hosts: null,
    limits: { ...defaultLimits, allowPrivateNetwork: true, maxFileBytes },
    store,
  });
}

function urlOf(path: string) {
  return `http://127.0.0.1:${server.port}${path}`;
}

describe("stream helpers", () => {
  test("readChunks regroups a stream into chunks of one size", async () => {
    const bytes = patterned(2500);
    const chunks: Uint8Array[] = [];
    for await (const chunk of readChunks(streamOf(bytes, 700), 1000)) chunks.push(chunk);
    expect(chunks.map((chunk) => chunk.byteLength)).toEqual([1000, 1000, 500]);
    expect(Buffer.concat(chunks)).toEqual(Buffer.from(bytes));
  });

  test("readChunks yields nothing for an empty stream", async () => {
    const chunks: Uint8Array[] = [];
    for await (const chunk of readChunks(streamOf(new Uint8Array(), 10), 1000)) chunks.push(chunk);
    expect(chunks).toEqual([]);
  });

  test("limitStream fails once the stream passes the limit", async () => {
    await expect(
      readAll(limitStream(streamOf(patterned(3000), 500), 2000, "too big")),
    ).rejects.toThrow("too big");
    expect(await readAll(limitStream(streamOf(patterned(2000), 500), 2000, "too big"))).toEqual(
      patterned(2000),
    );
  });

  test("a file value is recognized in both forms", () => {
    expect(isFileValue({ name: "a", mimeType: "b/c", size: 1, base64: "AA==" })).toBe(true);
    expect(isFileValue({ name: "a", mimeType: "b/c", size: 1, id: "filesystem:p/r/f" })).toBe(true);
    expect(isFileValue({ name: "a", mimeType: "b/c", size: 1 })).toBe(false);
  });
});

describe("plugin files in memory", () => {
  const files = createPluginFiles({ limits: defaultLimits });

  test("keeps the content inside the value", async () => {
    const bytes = patterned(5000);
    const file = await files.create({ name: "a.bin", mimeType: "application/x-test", bytes });
    expect(isInlineFile(file)).toBe(true);
    expect(await files.bytes(file, megabyte)).toEqual(bytes);
    const chunks: Uint8Array[] = [];
    for await (const chunk of files.chunks(file, 2000)) chunks.push(chunk);
    expect(chunks.map((chunk) => chunk.byteLength)).toEqual([2000, 2000, 1000]);
  });

  test("refuses a file over the limit", async () => {
    await expect(
      files.create({
        name: "big.bin",
        mimeType: "application/x-test",
        bytes: new Uint8Array(defaultLimits.maxFileBytes + 1),
      }),
    ).rejects.toThrow("big.bin is larger than 5 MB");
  });

  test("explains that a stored file cannot be read", async () => {
    const stored: StoredFile = { id: "filesystem:p/r/f", name: "a.bin", mimeType: "a/b", size: 3 };
    await expect(files.bytes(stored, megabyte)).rejects.toThrow("keeps files in memory");
  });
});

describe("plugin files with a store", () => {
  test("writes to the store and reads back through it", async () => {
    const { store, saved } = memoryStore();
    const files = createPluginFiles({ store, limits: defaultLimits });
    const bytes = patterned(4500);
    const file = await files.create({ name: "a.bin", mimeType: "application/x-test", bytes });
    expect(file).toEqual({
      id: "test:1",
      name: "a.bin",
      mimeType: "application/x-test",
      size: 4500,
    });
    expect(saved.size).toBe(1);
    expect(await files.bytes(file, megabyte)).toEqual(bytes);
    const chunks: Uint8Array[] = [];
    for await (const chunk of files.chunks(file, 2000)) chunks.push(chunk);
    expect(chunks.map((chunk) => chunk.byteLength)).toEqual([2000, 2000, 500]);
  });

  test("stops reading a stored file that is larger than it claims", async () => {
    const { store } = memoryStore();
    const files = createPluginFiles({ store, limits: defaultLimits });
    const file = await files.create({ name: "a.bin", mimeType: "a/b", bytes: patterned(4000) });
    await expect(files.bytes(file, 1000)).rejects.toThrow("larger than");
    await expect(files.bytes({ ...file, size: 10 }, 1000)).rejects.toThrow("larger than");
  });

  test("still reads a file whose content is inside the value", async () => {
    const { store } = memoryStore();
    const inline = await createPluginFiles({ limits: defaultLimits }).create({
      name: "a.bin",
      mimeType: "a/b",
      bytes: patterned(10),
    });
    const files = createPluginFiles({ store, limits: defaultLimits });
    expect(await files.bytes(inline, megabyte)).toEqual(patterned(10));
  });
});

describe("downloadFile", () => {
  test("returns the content inside the value without a store", async () => {
    const { file } = await httpOf().downloadFile(
      { url: urlOf("/sized?size=3000") },
      { name: "a.png" },
    );
    expect(file).toMatchObject({ name: "a.png", mimeType: "image/png", size: 3000 });
    expect(file && isInlineFile(file)).toBe(true);
  });

  test("streams into the store", async () => {
    const { store, saved } = memoryStore();
    const size = 3 * megabyte;
    const { file } = await httpOf(store).downloadFile(
      { url: urlOf(`/stream?size=${size}`) },
      { name: "video.mp4", mimeType: "video/mp4" },
    );
    expect(file).toEqual({ id: "test:1", name: "video.mp4", mimeType: "video/mp4", size });
    expect(saved.get("test:1")).toEqual(patterned(size));
  });

  test("refuses a download over the file limit", async () => {
    const { store, saved } = memoryStore();
    const http = httpOf(store, megabyte);
    await expect(
      http.downloadFile({ url: urlOf(`/sized?size=${2 * megabyte}`) }, { name: "a.bin" }),
    ).rejects.toThrow("a.bin is larger than 1 MB");
    await expect(
      http.downloadFile({ url: urlOf(`/stream?size=${2 * megabyte}`) }, { name: "b.bin" }),
    ).rejects.toThrow("b.bin is larger than 1 MB");
    expect(saved.size).toBe(0);
  });

  test("returns no file for an error status", async () => {
    const response = await httpOf().downloadFile(
      { url: urlOf("/missing"), failOnErrorStatus: false },
      { name: "a.bin" },
    );
    expect(response.status).toBe(404);
    expect(response.file).toBeNull();
  });
});
