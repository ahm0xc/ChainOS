import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { InstallValues, PluginFiles, PluginHttp } from "../contract.ts";
import { formDataOf } from "../elevenlabs/api.ts";
import { isFileValue, megabytesOf } from "../files.ts";
import { callGraph, isRecord, phoneNumberIdOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { isLink, linkOf, mediaIdOf } from "./input.ts";

export const mediaKinds = ["image", "video", "audio", "document", "sticker"] as const;

export type MediaKind = (typeof mediaKinds)[number];

export const fileTimeoutMs = 120_000;

const megabyte = 1024 * 1024;
const formOverheadBytes = 64 * 1024;

const maxUploadBytes: Record<MediaKind, number> = {
  image: 5 * megabyte,
  video: 16 * megabyte,
  audio: 16 * megabyte,
  document: 100 * megabyte,
  sticker: 500 * 1024,
};

const mimeTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  aac: "audio/aac",
  amr: "audio/amr",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  "3gp": "video/3gpp",
  pdf: "application/pdf",
  txt: "text/plain",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function mimeTypeOfName(name: string) {
  const extension = name.split(".").at(-1)?.toLowerCase() ?? "";
  return Object.hasOwn(mimeTypes, extension) ? mimeTypes[extension] : undefined;
}

export function extensionOfMimeType(mimeType: string) {
  const base = mimeType.split(";", 1)[0]!.trim().toLowerCase();
  return Object.keys(mimeTypes).find((extension) => mimeTypes[extension] === base) ?? null;
}

type MediaContext = {
  http: PluginHttp;
  files: PluginFiles;
  limits: EngineLimits;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

export type MediaSource = { source: JsonRecord; name: string | null };

export async function mediaSourceOf(
  value: JsonValue | undefined,
  kind: MediaKind,
  { http, files, limits, installed, signal }: MediaContext,
): Promise<MediaSource> {
  if (isRecord(value) && stringOf(value.mediaId)) {
    return { source: { id: mediaIdOf(value) }, name: stringOf(value.name) };
  }
  if (!isFileValue(value)) {
    const text = textOf(value ?? "").trim();
    if (!text) throw new Error("Choose or pass a file.");
    if (isLink(text)) return { source: { link: linkOf(text, "file link") }, name: null };
    if (/^\d{1,40}$/.test(text)) return { source: { id: text }, name: null };
    throw new Error("Pass a file from an earlier node, a public link or a WhatsApp media ID.");
  }
  const maxBytes = Math.min(maxUploadBytes[kind], limits.maxHttpRequestBytes - formOverheadBytes);
  if (value.size > maxBytes) {
    throw new Error(
      `${value.name || "The file"} is larger than ${megabytesOf(maxBytes)} MB, which is the most this node can send as ${kind}.`,
    );
  }
  const phoneNumberId = phoneNumberIdOf(installed);
  const name = value.name || kind;
  const mimeType =
    value.mimeType && value.mimeType !== "application/octet-stream"
      ? value.mimeType
      : (mimeTypeOfName(name) ?? "application/octet-stream");
  const form = formDataOf([
    { name: "messaging_product", value: "whatsapp" },
    { name: "type", value: mimeType },
    { name: "file", file: { name, mimeType, bytes: await files.bytes(value, maxBytes) } },
  ]);
  const uploaded = await callGraph({
    http,
    values: installed,
    signal,
    method: "POST",
    path: `${phoneNumberId}/media`,
    request: {
      headers: { "Content-Type": form.contentType },
      bodyBytes: form.bytes,
      timeoutMs: fileTimeoutMs,
    },
  });
  const id = stringOf(uploaded.id);
  if (!id) throw new Error("WhatsApp did not return an ID for the uploaded file.");
  return { source: { id }, name: value.name || null };
}
