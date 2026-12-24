import type { JsonValue } from "../../graph.ts";
import { isRecord, numberOf, stringOf } from "./api.ts";

export const maxDownloadBytes = 20 * 1024 * 1024;

const mimeTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  oga: "audio/ogg",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
  zip: "application/zip",
};

const fileKinds = [
  "voice",
  "audio",
  "video",
  "video_note",
  "animation",
  "document",
  "sticker",
] as const;

export function mimeTypeOfName(name: string) {
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  return Object.hasOwn(mimeTypes, extension) ? mimeTypes[extension] : undefined;
}

function largestPhotoOf(value: JsonValue | undefined) {
  if (!Array.isArray(value)) return null;
  const sizes = value.filter((item) => isRecord(item));
  const areaOf = (item: (typeof sizes)[number]) =>
    (numberOf(item.width) ?? 0) * (numberOf(item.height) ?? 0);
  return sizes.sort((first, second) => areaOf(second) - areaOf(first))[0] ?? null;
}

export function fileInfoOf(message: { [key: string]: JsonValue }) {
  const photo = largestPhotoOf(message.photo);
  const type = photo ? "photo" : fileKinds.find((kind) => isRecord(message[kind]));
  if (!type) return null;
  const file = photo ?? message[type];
  if (!isRecord(file ?? undefined)) return null;
  const record = file as { [key: string]: JsonValue };
  const fileId = stringOf(record.file_id);
  if (!fileId) return null;
  return {
    fileId,
    type,
    name: stringOf(record.file_name),
    mimeType: photo ? "image/jpeg" : stringOf(record.mime_type),
    size: numberOf(record.file_size),
  };
}
