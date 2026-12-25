import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isFileValue } from "../files.ts";
import type { FileValue } from "../files.ts";

export type ChannelRef = { id: string } | { forHandle: string } | { forUsername: string };

export const maxThumbnailBytes = 2 * 1024 * 1024;

const videoIdPattern = /^[\w-]{11}$/;
const channelIdPattern = /^UC[\w-]{22}$/;
const playlistIdPattern = /^[\w-]{2,}$/;
const commentIdPattern = /^[\w-]+(\.[\w-]+)?$/;
const handlePattern = /^@[\w.-]+$/;
const linkPattern = /^(https?:\/\/)?([\w-]+\.)*(youtube\.com|youtu\.be)\//i;
const thumbnailTypes = ["image/jpeg", "image/png"];

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

function linkOf(text: string) {
  if (!linkPattern.test(text)) return null;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

function segmentsOf(link: URL) {
  try {
    return link.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new Error(`${link.href} is not a valid link. Check it for a stray % sign.`);
  }
}

function videoIdOfLink(link: URL) {
  const [first, second] = segmentsOf(link);
  if (link.hostname.toLowerCase().endsWith("youtu.be")) return first ?? null;
  const fromQuery = link.searchParams.get("v");
  if (fromQuery) return fromQuery;
  return first && ["shorts", "embed", "live", "v"].includes(first) ? (second ?? null) : null;
}

export function videoIdOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter a video ID.");
  const link = linkOf(text);
  const id = link ? videoIdOfLink(link) : text;
  if (!id || !videoIdPattern.test(id)) {
    throw new Error(`${text} is not a YouTube video. Use the video ID or the link of the video.`);
  }
  return id;
}

function channelRefOfLink(link: URL): ChannelRef | null {
  const [first, second] = segmentsOf(link);
  if (first === "channel" && second) return { id: second };
  if (first === "user" && second) return { forUsername: second };
  if (first?.startsWith("@")) return { forHandle: first };
  return null;
}

export function channelRefOf(value: JsonValue): ChannelRef {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter a channel.");
  const link = linkOf(text);
  const ref = link ? channelRefOfLink(link) : handlePattern.test(text) ? { forHandle: text } : null;
  const found = ref ?? { id: text };
  if ("id" in found && !channelIdPattern.test(found.id)) {
    throw new Error(
      `${text} is not a YouTube channel. Use the channel ID that starts with UC, a handle such as @name, or the link of the channel.`,
    );
  }
  return found;
}

export function optionalChannelRefOf(value: JsonValue) {
  return isBlank(value) ? null : channelRefOf(value);
}

export function playlistIdOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter a playlist ID.");
  const link = linkOf(text);
  const id = link ? link.searchParams.get("list") : text;
  if (!id || !playlistIdPattern.test(id)) {
    throw new Error(
      `${text} is not a YouTube playlist. Use the playlist ID or the link of the playlist.`,
    );
  }
  return id;
}

export function commentIdOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter a comment ID.");
  const link = linkOf(text);
  const id = link ? link.searchParams.get("lc") : text;
  if (!id || !commentIdPattern.test(id)) {
    throw new Error(`${text} is not a YouTube comment ID. Use the id that List Comments returns.`);
  }
  return id;
}

export function parentCommentIdOf(value: JsonValue) {
  return commentIdOf(value).split(".")[0] as string;
}

export function limitOf(value: JsonValue, max: number, fallback: number) {
  const text = textOf(value).trim();
  if (!text) return fallback;
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1 || count > max) {
    throw new Error(`Max results must be a whole number from 1 to ${max}.`);
  }
  return count;
}

export function requiredTextOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function optionalTextOf(value: JsonValue) {
  return isBlank(value) ? null : textOf(value).trim();
}

export function tagsOf(value: JsonValue) {
  if (Array.isArray(value)) return value.map((item) => textOf(item).trim()).filter(Boolean);
  if (isBlank(value)) return null;
  return textOf(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function dateOf(value: JsonValue, label: string) {
  if (isBlank(value)) return null;
  const text = textOf(value).trim();
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(`${text} is not a date for ${label}. Use a form such as 2026-01-31.`);
  }
  return new Date(time).toISOString();
}

export function thumbnailOf(value: JsonValue): FileValue {
  if (!isFileValue(value)) {
    throw new Error(
      "The image must be a file from another node, such as the file that Download File in Google Drive returns.",
    );
  }
  const mimeType = value.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!thumbnailTypes.includes(mimeType)) {
    throw new Error(`${value.name} is ${mimeType || "an unknown type"}. Use a JPEG or a PNG.`);
  }
  if (value.size > maxThumbnailBytes) {
    throw new Error(
      `${value.name} is ${(value.size / 1024 / 1024).toFixed(1)} MB, and YouTube accepts thumbnails up to 2 MB.`,
    );
  }
  return { ...value, mimeType };
}
