import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { isFileValue, mimeHeaderOf } from "../files.ts";
import type { FileValue } from "../files.ts";

const multipartOverheadBytes = 64 * 1024;

export function modelOf(value: JsonValue | undefined) {
  const model = textOf(value ?? "").trim();
  if (!model) throw new Error("Enter a model, such as gpt-5-mini.");
  if (/\s/.test(model)) throw new Error(`${model} is not a model name. It cannot contain spaces.`);
  return model;
}

export function requireText(value: JsonValue, message: string) {
  const text = textOf(value);
  if (!text.trim()) throw new Error(message);
  return text;
}

function escapedOf(text: string) {
  return text.replace(/[\r\n"\\]/g, (character) => encodeURIComponent(character));
}

export function formDataOf(
  fields: Record<string, string>,
  file: { field: string; name: string; mimeType: string; bytes: Uint8Array },
) {
  const boundary = `chainos-${crypto.randomUUID()}`;
  const parts = Object.entries(fields).map(
    ([name, value]) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${escapedOf(name)}"\r\n\r\n${value}\r\n`,
  );
  const head = `${parts.join("")}--${boundary}\r\nContent-Disposition: form-data; name="${escapedOf(file.field)}"; filename="${escapedOf(file.name)}"\r\nContent-Type: ${mimeHeaderOf(file.mimeType)}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    bytes: new Uint8Array(Buffer.concat([Buffer.from(head), file.bytes, Buffer.from(tail)])),
  };
}

export async function audioOf(value: JsonValue, limits: EngineLimits, files: PluginFiles) {
  if (!isFileValue(value)) {
    throw new Error("Pass the audio as a file from another node, such as a Drive download.");
  }
  const file: FileValue = value;
  const maxBytes = Math.min(
    limits.maxFileBytes,
    limits.maxHttpRequestBytes - multipartOverheadBytes,
  );
  if (file.size > maxBytes) {
    const megabytes = Math.floor(maxBytes / 1024 / 1024);
    throw new Error(
      `${file.name || "The audio file"} is larger than ${megabytes} MB, which is the most a node can send.`,
    );
  }
  return { file, bytes: await files.bytes(file, maxBytes) };
}
