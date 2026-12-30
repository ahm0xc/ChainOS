import { describe, expect, test } from "bun:test";

import { readAll } from "@repo/engine";

import { boundaryOf, fileNameOf, isUploadError, readMultipart } from "./multipart";
import type { MultipartLimits } from "./multipart";

const limits: MultipartLimits = {
  maxParts: 10,
  maxFiles: 3,
  maxNameLength: 50,
  maxHeaderBytes: 1024,
  maxFieldBytes: 1000,
  maxFileBytes: 5000,
};

function chunked(bytes: Uint8Array, size: number) {
  let offset = 0;
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      pulled += 1;
      controller.enqueue(bytes.slice(offset, offset + size));
      offset += size;
    },
  });
  return { stream, pulled: () => pulled };
}

async function encoded(form: FormData) {
  const response = new Response(form);
  const boundary = boundaryOf(response.headers.get("content-type") ?? "");
  return { boundary: boundary!, bytes: new Uint8Array(await response.arrayBuffer()) };
}

async function parse(bytes: Uint8Array, boundary: string, size: number, use = limits) {
  const files: Record<string, { name: string; mimeType: string; bytes: Uint8Array }> = {};
  const fields = await readMultipart(chunked(bytes, size).stream, boundary, use, async (file) => {
    files[file.field] = {
      name: file.name,
      mimeType: file.mimeType,
      bytes: await readAll(file.content),
    };
  });
  return { fields, files };
}

async function statusOf(work: Promise<unknown>) {
  try {
    await work;
    return null;
  } catch (error) {
    return isUploadError(error) ? error.status : -1;
  }
}

describe("readMultipart", () => {
  test("gives the same result however the bytes are cut into chunks", async () => {
    const content = Uint8Array.from({ length: 700 }, (_, index) => index % 256);
    const form = new FormData();
    form.append("title", "Line one\r\n--not a boundary\r\nLine three");
    form.append("empty", "");
    form.append("doc", new File([content], "a b.bin", { type: "application/x-test" }));
    form.append("tail", "end");
    const { boundary, bytes } = await encoded(form);

    for (const size of [1, 2, 3, 7, 16, 61, 64, 1000, bytes.byteLength]) {
      const { fields, files } = await parse(bytes, boundary, size);
      expect(fields).toEqual({
        title: "Line one\r\n--not a boundary\r\nLine three",
        empty: "",
        tail: "end",
      });
      expect(files.doc?.name).toBe("a b.bin");
      expect(files.doc?.mimeType).toBe("application/x-test");
      expect(Buffer.from(files.doc!.bytes).equals(Buffer.from(content))).toBe(true);
    }
  });

  test("stops reading at the chunk that passes the file limit", async () => {
    const form = new FormData();
    form.append("big", new File([new Uint8Array(200_000)], "big.bin"));
    const { boundary, bytes } = await encoded(form);
    const source = chunked(bytes, 1000);
    const status = await statusOf(
      readMultipart(source.stream, boundary, limits, async (file) => {
        await readAll(file.content);
      }),
    );
    expect(status).toBe(413);
    expect(source.pulled()).toBeLessThan(10);
  });

  test("refuses too many files, parts and a field with no name", async () => {
    const files = new FormData();
    for (let index = 0; index < 4; index++) files.append(`f${index}`, new File(["x"], "x.txt"));
    const many = await encoded(files);
    expect(await statusOf(parse(many.bytes, many.boundary, 64))).toBe(413);

    const parts = new FormData();
    for (let index = 0; index < 11; index++) parts.append(`p${index}`, "x");
    const crowded = await encoded(parts);
    expect(await statusOf(parse(crowded.bytes, crowded.boundary, 64))).toBe(413);

    const nameless = Buffer.from("--b\r\nContent-Disposition: form-data\r\n\r\nx\r\n--b--\r\n");
    expect(await statusOf(parse(nameless, "b", 64))).toBe(400);

    const headers = Buffer.from(`--b\r\nX-Padding: ${"a".repeat(2000)}\r\n\r\nx\r\n--b--\r\n`);
    expect(await statusOf(parse(headers, "b", 64))).toBe(400);
  });

  test("skips a file input that was left empty", async () => {
    const body = Buffer.from(
      '--b\r\nContent-Disposition: form-data; name="photo"; filename=""\r\nContent-Type: application/octet-stream\r\n\r\n\r\n--b--\r\n',
    );
    expect(await parse(body, "b", 5)).toEqual({ fields: {}, files: {} });
  });

  test("keeps only the last part of a file path as its name", () => {
    expect(fileNameOf("../../etc/passwd")).toBe("passwd");
    expect(fileNameOf("C:\\Users\\me\\report.pdf")).toBe("report.pdf");
    expect(fileNameOf("\u0000\u0007")).toBe("file");
  });
});
