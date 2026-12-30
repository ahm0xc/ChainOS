import { megabytesOf } from "@repo/engine/plugins";

export type UploadError = Error & { status: number };

export function uploadError(status: number, message: string): UploadError {
  return Object.assign(new Error(message), { status });
}

export function isUploadError(error: unknown): error is UploadError {
  return error instanceof Error && "status" in error && typeof error.status === "number";
}

export type MultipartLimits = {
  maxParts: number;
  maxFiles: number;
  maxNameLength: number;
  maxHeaderBytes: number;
  maxFieldBytes: number;
  maxFileBytes: number;
};

export type MultipartFile = {
  field: string;
  name: string;
  mimeType: string;
  content: ReadableStream<Uint8Array>;
};

const lineBreak = Buffer.from("\r\n");
const headerEnd = Buffer.from("\r\n\r\n");
const maxPaddingBytes = 1024;

function malformed() {
  return uploadError(400, "The multipart form in the request body is not valid.");
}

export function boundaryOf(contentType: string) {
  const match = /;\s*boundary=(?:"([^"]{1,70})"|([^;\s]{1,70}))/i.exec(contentType);
  return match?.[1] ?? match?.[2] ?? null;
}

function parameterOf(header: string, name: string) {
  const match = new RegExp(`;\\s*${name}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]*))`, "i").exec(
    header,
  );
  if (!match) return null;
  return match[1] === undefined ? (match[2] ?? "") : match[1].replace(/\\(.)/g, "$1");
}

export function fileNameOf(raw: string) {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = Array.from(base)
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join("")
    .trim()
    .slice(0, 255);
  return clean || "file";
}

export function mimeTypeOf(raw: string | null | undefined) {
  const type = (raw ?? "").trim();
  return type.length > 0 && type.length <= 255 && /^[\x20-\x7e]+$/.test(type)
    ? type
    : "application/octet-stream";
}

export function streamOf(chunks: AsyncGenerator<Uint8Array>) {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}

// Reads the form one part at a time and never holds more than a file's current chunk. Every limit is
// checked as the bytes arrive, so a request that breaks one is dropped without being read to its end.
export async function readMultipart(
  body: ReadableStream<Uint8Array>,
  boundary: string,
  limits: MultipartLimits,
  saveFile: (file: MultipartFile) => Promise<void>,
) {
  const reader = body.getReader();
  const delimiter = Buffer.from(`\r\n--${boundary}`);
  let buffer: Buffer = Buffer.from(lineBreak);
  let ended = false;
  let failure: UploadError | null = null;

  function fail(error: UploadError): never {
    failure = error;
    throw error;
  }

  async function more() {
    if (ended) return false;
    const { done, value } = await reader.read();
    if (done) {
      ended = true;
      return false;
    }
    buffer = buffer.length === 0 ? Buffer.from(value) : Buffer.concat([buffer, value]);
    return true;
  }

  async function readUntil(marker: Buffer, maxBytes: number, tooLong: () => UploadError) {
    for (;;) {
      const index = buffer.indexOf(marker);
      if (index !== -1) {
        if (index > maxBytes) fail(tooLong());
        const found = buffer.subarray(0, index);
        buffer = buffer.subarray(index + marker.length);
        return found;
      }
      if (buffer.length > maxBytes + marker.length) fail(tooLong());
      if (!(await more())) fail(malformed());
    }
  }

  async function* contentOf(): AsyncGenerator<Uint8Array> {
    for (;;) {
      const index = buffer.indexOf(delimiter);
      if (index !== -1) {
        const last = buffer.subarray(0, index);
        buffer = buffer.subarray(index + delimiter.length);
        if (last.length > 0) yield last;
        return;
      }
      const safe = buffer.length - (delimiter.length - 1);
      if (safe > 0) {
        const chunk = buffer.subarray(0, safe);
        buffer = buffer.subarray(safe);
        yield chunk;
      }
      if (!(await more())) fail(malformed());
    }
  }

  async function* capped(chunks: AsyncGenerator<Uint8Array>, count: (bytes: number) => void) {
    for await (const chunk of chunks) {
      count(chunk.byteLength);
      yield chunk;
    }
  }

  const fields = new Map<string, string>();
  let parts = 0;
  let files = 0;
  let fieldBytes = 0;
  let fileBytes = 0;

  try {
    await readUntil(delimiter, maxPaddingBytes, malformed);
    for (;;) {
      while (buffer.length < 2 && (await more()));
      if (buffer.subarray(0, 2).toString() === "--") {
        buffer = Buffer.alloc(0);
        let trailing = 0;
        while (await more()) {
          trailing += buffer.length;
          buffer = Buffer.alloc(0);
          if (trailing > maxPaddingBytes) fail(malformed());
        }
        return Object.fromEntries(fields);
      }

      parts += 1;
      if (parts > limits.maxParts) {
        fail(uploadError(413, `The form has more than ${limits.maxParts} parts.`));
      }
      const head = await readUntil(headerEnd, limits.maxHeaderBytes, () =>
        uploadError(400, "A part of the form has headers that are too long."),
      );
      const [padding = "", ...lines] = head.toString("utf8").split("\r\n");
      if (padding.trim() !== "") fail(malformed());
      const headers = new Map<string, string>();
      for (const line of lines) {
        const split = line.indexOf(":");
        if (split > 0)
          headers.set(line.slice(0, split).trim().toLowerCase(), line.slice(split + 1));
      }
      const disposition = headers.get("content-disposition") ?? "";
      const field = parameterOf(disposition, "name");
      if (!/^\s*form-data/i.test(disposition) || field === null) fail(malformed());
      if (field.length === 0 || field.length > limits.maxNameLength) {
        fail(
          uploadError(
            400,
            `A form field name is empty or longer than ${limits.maxNameLength} characters.`,
          ),
        );
      }

      const fileName = parameterOf(disposition, "filename");
      if (fileName === null) {
        const chunks: Uint8Array[] = [];
        for await (const chunk of contentOf()) {
          fieldBytes += chunk.byteLength;
          if (fieldBytes > limits.maxFieldBytes) {
            fail(uploadError(413, "The fields of the form are larger than the body limit."));
          }
          chunks.push(chunk);
        }
        fields.set(field, Buffer.concat(chunks).toString("utf8"));
        continue;
      }

      const content = capped(contentOf(), (bytes) => {
        fileBytes += bytes;
        if (fileBytes > limits.maxFileBytes) {
          fail(
            uploadError(
              413,
              `The files in the request are larger than ${megabytesOf(limits.maxFileBytes)} MB.`,
            ),
          );
        }
      });
      const first = await content.next();
      // A browser sends a file input that was left empty as a part with no name and no content.
      if (first.done && fileName === "") continue;
      files += 1;
      if (files > limits.maxFiles) {
        fail(uploadError(413, `The form has more than ${limits.maxFiles} files.`));
      }
      let finished = first.done === true;
      async function* whole() {
        if (!first.done) yield first.value;
        yield* content;
        finished = true;
      }
      await saveFile({
        field,
        name: fileNameOf(fileName),
        mimeType: mimeTypeOf(headers.get("content-type")),
        content: streamOf(whole()),
      });
      if (!finished) fail(uploadError(500, "A file in the request was not read to its end."));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw failure ?? error;
  }
}
