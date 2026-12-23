import type { JsonValue } from "../../graph.ts";
import type { PluginFiles } from "../contract.ts";
import type { FileValue } from "../files.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { callDropbox } from "./api.ts";
import type { DropboxCall } from "./api.ts";

// Each chunk has to fit in a single request.
const chunkBytes = 4 * 1024 * 1024;
const chunkTimeoutMs = 120_000;

export async function uploadInChunks(options: {
  call: DropboxCall;
  files: PluginFiles;
  commit: JsonRecord;
  file: FileValue;
}): Promise<JsonValue> {
  const { call, file } = options;
  let sessionId = "";
  let sent = 0;
  for await (const chunk of options.files.chunks(file, chunkBytes)) {
    if (sessionId) {
      await callDropbox(call, {
        path: "/files/upload_session/append_v2",
        args: { cursor: { session_id: sessionId, offset: sent }, close: false },
        bodyBytes: chunk,
        timeoutMs: chunkTimeoutMs,
      });
    } else {
      const started = await callDropbox(call, {
        path: "/files/upload_session/start",
        args: { close: false },
        bodyBytes: chunk,
        timeoutMs: chunkTimeoutMs,
      });
      sessionId =
        isRecord(started) && typeof started.session_id === "string" ? started.session_id : "";
      if (!sessionId) throw new Error("Dropbox did not start the upload. Try again.");
    }
    sent += chunk.byteLength;
  }
  if (!sessionId || sent !== file.size) {
    throw new Error(
      `${file.name || "The file"} was not uploaded, because ${sent} of its ${file.size} bytes could be read.`,
    );
  }
  return callDropbox(call, {
    path: "/files/upload_session/finish",
    args: { cursor: { session_id: sessionId, offset: sent }, commit: options.commit },
    bodyBytes: new Uint8Array(),
    timeoutMs: chunkTimeoutMs,
  });
}
