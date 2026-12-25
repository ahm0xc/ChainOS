import type { JsonValue } from "../../graph.ts";
import type { PluginFiles } from "../contract.ts";
import type { FileValue } from "../files.ts";
import type { JsonRecord } from "../google/api.ts";
import { driveUploadBase, requestDrive } from "./api.ts";
import type { DriveCall } from "./api.ts";
import { headerMimeTypeOf } from "./files.ts";

// Google only accepts resumable chunks in multiples of 256 KB, and each one has to fit in a single request.
const chunkBytes = 4 * 1024 * 1024;
const chunkTimeoutMs = 120_000;

export async function uploadInChunks(options: {
  call: Omit<DriveCall, "request">;
  files: PluginFiles;
  method: "POST" | "PATCH";
  path: string;
  query: Record<string, string>;
  metadata: JsonRecord;
  mimeType: string;
  file: FileValue;
}): Promise<JsonValue> {
  const { call, file } = options;
  const mimeType = headerMimeTypeOf(options.mimeType);
  const started = await requestDrive({
    ...call,
    request: {
      method: options.method,
      base: driveUploadBase,
      path: options.path,
      query: { ...options.query, uploadType: "resumable" },
      headers: {
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(file.size),
      },
      json: options.metadata,
    },
  });
  const session = started.headers.location;
  if (!session) throw new Error("Google Drive did not start the upload. Try again.");

  let sent = 0;
  let finished: JsonValue | undefined;
  for await (const chunk of options.files.chunks(file, chunkBytes)) {
    const end = sent + chunk.byteLength;
    const response = await requestDrive({
      ...call,
      request: {
        method: "PUT",
        url: session,
        headers: { "Content-Range": `bytes ${sent}-${end - 1}/${file.size}` },
        bodyBytes: chunk,
        timeoutMs: chunkTimeoutMs,
      },
    });
    sent = end;
    finished = response.status === 308 ? undefined : response.body;
  }
  if (finished === undefined) {
    throw new Error(
      `${file.name || "The file"} was not uploaded, because Google Drive received ${sent} of the ${file.size} bytes it expected.`,
    );
  }
  return finished;
}
