import type { JsonValue } from "../graph.ts";

export type InlineFile = {
  name: string;
  mimeType: string;
  size: number;
  base64: string;
};

export type StoredFile = {
  name: string;
  mimeType: string;
  size: number;
  id: string;
};

export type FileValue = InlineFile | StoredFile;

export type FileStore = {
  write: (input: {
    name: string;
    mimeType: string;
    content: Uint8Array | ReadableStream<Uint8Array>;
  }) => Promise<StoredFile>;
  read: (file: StoredFile) => Promise<ReadableStream<Uint8Array>>;
};

const textMimeTypes = new Set([
  "application/json",
  "application/xml",
  "application/javascript",
  "application/x-javascript",
  "application/x-yaml",
  "application/yaml",
  "application/x-sh",
  "application/sql",
  "application/csv",
]);

export function isFileValue(value: JsonValue | undefined): value is FileValue {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return (
    typeof value.name === "string" &&
    typeof value.mimeType === "string" &&
    typeof value.size === "number" &&
    (typeof value.base64 === "string" || typeof value.id === "string")
  );
}

export function mimeHeaderOf(mimeType: string) {
  return /^[\x20-\x7e]+$/.test(mimeType) ? mimeType : "application/octet-stream";
}

export function isInlineFile(file: FileValue): file is InlineFile {
  return "base64" in file && typeof file.base64 === "string";
}

export function fileValueOf(input: {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}): InlineFile {
  return {
    name: input.name,
    mimeType: input.mimeType,
    size: input.bytes.byteLength,
    base64: Buffer.from(input.bytes).toString("base64"),
  };
}

export function bytesOfFile(file: InlineFile) {
  return new Uint8Array(Buffer.from(file.base64, "base64"));
}

export function megabytesOf(bytes: number) {
  const megabytes = bytes / 1024 / 1024;
  return megabytes >= 10 || Number.isInteger(megabytes)
    ? String(Math.round(megabytes))
    : megabytes.toFixed(1);
}

export function limitStream(source: ReadableStream<Uint8Array>, maxBytes: number, message: string) {
  const reader = source.getReader();
  let total = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        controller.error(new Error(message));
        return;
      }
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

export async function* readChunks(source: ReadableStream<Uint8Array>, chunkBytes: number) {
  const reader = source.getReader();
  let pending: Uint8Array[] = [];
  let held = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      let rest = value;
      while (held + rest.byteLength >= chunkBytes) {
        const take = chunkBytes - held;
        yield new Uint8Array(Buffer.concat([...pending, rest.subarray(0, take)]));
        rest = rest.subarray(take);
        pending = [];
        held = 0;
      }
      if (rest.byteLength > 0) {
        pending.push(rest);
        held += rest.byteLength;
      }
    }
    if (held > 0) yield new Uint8Array(Buffer.concat(pending));
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function readAll(source: ReadableStream<Uint8Array>) {
  const reader = source.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function isTextMimeType(mimeType: string) {
  const type = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    type.startsWith("text/") ||
    textMimeTypes.has(type) ||
    type.endsWith("+json") ||
    type.endsWith("+xml")
  );
}

export function textOfBytes(bytes: Uint8Array) {
  return new TextDecoder().decode(bytes);
}

export function bytesOfText(text: string) {
  return new TextEncoder().encode(text);
}
