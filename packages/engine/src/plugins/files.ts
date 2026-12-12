import type { JsonValue } from "../graph.ts";

export type FileValue = {
  name: string;
  mimeType: string;
  size: number;
  base64: string;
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
    typeof value.base64 === "string" &&
    typeof value.size === "number"
  );
}

export function fileValueOf(input: {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}): FileValue {
  return {
    name: input.name,
    mimeType: input.mimeType,
    size: input.bytes.byteLength,
    base64: Buffer.from(input.bytes).toString("base64"),
  };
}

export function bytesOfFile(file: FileValue) {
  return new Uint8Array(Buffer.from(file.base64, "base64"));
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
