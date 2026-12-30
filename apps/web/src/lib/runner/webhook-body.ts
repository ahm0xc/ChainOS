import type { FileStore } from "@repo/engine";
import type { JsonValue } from "@repo/engine/graph";
import { fileValueOf, isTextMimeType, megabytesOf, readAll } from "@repo/engine/plugins";
import type { FileValue } from "@repo/engine/plugins";

import {
  boundaryOf,
  fileNameOf,
  mimeTypeOf,
  readMultipart,
  streamOf,
  uploadError,
} from "./multipart";

export type WebhookBody = {
  text: string;
  body: JsonValue;
  files?: Record<string, FileValue>;
};

export type BodyLimits = { textBytes: number; fileBytes: number };

const maxParts = 100;
const maxFiles = 20;
const maxNameLength = 200;
const maxHeaderBytes = 8192;

export async function readBytesLimited(body: ReadableStream<Uint8Array>, limitBytes: number) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limitBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export function parseBody(text: string, contentType: string): JsonValue {
  if (!text) return null;
  if (contentType.toLowerCase().includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

function tooLarge(limits: BodyLimits) {
  return uploadError(
    413,
    `The files in the request are larger than ${megabytesOf(limits.fileBytes)} MB.`,
  );
}

function freeKeyOf(taken: Record<string, FileValue>, field: string) {
  if (!(field in taken)) return field;
  for (let copy = 2; ; copy++) {
    if (!(`${field}_${copy}` in taken)) return `${field}_${copy}`;
  }
}

async function keep(
  store: FileStore | undefined,
  file: { name: string; mimeType: string; content: ReadableStream<Uint8Array> },
): Promise<FileValue> {
  if (store) return store.write(file);
  return fileValueOf({
    name: file.name,
    mimeType: file.mimeType,
    bytes: await readAll(file.content),
  });
}

async function* cappedChunks(body: ReadableStream<Uint8Array>, maxBytes: number, over: () => void) {
  const reader = body.getReader();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      total += value.byteLength;
      if (total > maxBytes) over();
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function attachmentNameOf(request: Request) {
  const disposition = request.headers.get("content-disposition") ?? "";
  const match = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/i.exec(disposition);
  return fileNameOf(match?.[1] ?? match?.[2] ?? "");
}

function kindOf(request: Request, acceptFiles: boolean) {
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!acceptFiles || !request.body || !type) return "text";
  if (type === "multipart/form-data") return "form";
  if (type === "application/x-www-form-urlencoded" || isTextMimeType(type)) return "text";
  return request.headers.get("content-length") === "0" ? "text" : "file";
}

export function carriesFiles(request: Request, acceptFiles: boolean) {
  return kindOf(request, acceptFiles) !== "text";
}

// Text is held in memory up to the body limit. Files go to the store as they arrive, and a request
// whose files pass the file limit is dropped at the chunk that crosses it. onStored is called before
// the first write, so the caller knows there is something to clean up if the request is refused.
export async function readWebhookBody(
  request: Request,
  body: ReadableStream<Uint8Array> | null,
  options: {
    acceptFiles: boolean;
    limits: BodyLimits;
    store: FileStore | undefined;
    onStored: () => void;
  },
): Promise<WebhookBody | null> {
  const { limits, store } = options;
  const contentType = request.headers.get("content-type") ?? "";
  const kind = kindOf(request, options.acceptFiles);
  const declared = Number(request.headers.get("content-length") ?? 0);

  if (kind === "text" || !body) {
    if (declared > limits.textBytes) return null;
    const bytes = body ? await readBytesLimited(body, limits.textBytes) : Buffer.alloc(0);
    if (bytes === null) return null;
    const text = new TextDecoder().decode(bytes);
    return {
      text,
      body: parseBody(text, contentType),
      ...(options.acceptFiles ? { files: {} } : {}),
    };
  }

  const overhead = kind === "form" ? limits.textBytes + maxParts * maxHeaderBytes : 0;
  if (declared > limits.fileBytes + overhead) throw tooLarge(limits);
  const files: Record<string, FileValue> = Object.create(null) as Record<string, FileValue>;

  if (kind === "file") {
    let failure: Error | null = null;
    const content = streamOf(
      cappedChunks(body, limits.fileBytes, () => {
        failure = tooLarge(limits);
        throw failure;
      }),
    );
    options.onStored();
    try {
      files.data = await keep(store, {
        name: attachmentNameOf(request),
        mimeType: mimeTypeOf(contentType),
        content,
      });
    } catch (error) {
      throw failure ?? error;
    }
    return { text: "", body: null, files: { ...files } };
  }

  const boundary = boundaryOf(contentType);
  if (!boundary) throw uploadError(400, "The multipart form in the request has no boundary.");
  const fields = await readMultipart(
    body,
    boundary,
    {
      maxParts,
      maxFiles,
      maxNameLength,
      maxHeaderBytes,
      maxFieldBytes: limits.textBytes,
      maxFileBytes: limits.fileBytes,
    },
    async (file) => {
      options.onStored();
      files[freeKeyOf(files, file.field)] = await keep(store, file);
    },
  );
  return { text: "", body: fields, files: { ...files } };
}
