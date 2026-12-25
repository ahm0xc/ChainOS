import type { JsonValue } from "../../graph.ts";
import type { PluginHttp, PollResult } from "../contract.ts";
import type { S3Connection } from "./api.ts";
import { listObjects, maxKeysPerPage, objectUrlOf } from "./objects.ts";

export const maxPagesPerCheck = 20;
export const maxSeenFiles = 1000;

const lookbackMs = 24 * 60 * 60 * 1000;

type Seen = [key: string, lastModified: string, etag: string | null];

type Found = { key: string; size: number; etag: string | null; lastModified: string };

type Watermark = { floor: string; seen: Seen[] };

type NewestOnly = { since: string; keys: string[] };

const epoch = new Date(0).toISOString();

function watermarkOf(state: JsonValue): Watermark | NewestOnly | null {
  if (!state || typeof state !== "object" || Array.isArray(state)) return null;
  if (typeof state.floor === "string" && Array.isArray(state.seen)) return state as Watermark;
  return typeof state.since === "string" && Array.isArray(state.keys)
    ? (state as NewestOnly)
    : null;
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function later(a: string, b: string) {
  return a > b ? a : b;
}

function lookbackFrom(time: string) {
  return new Date(Math.max(0, Date.parse(time) - lookbackMs)).toISOString();
}

function seenOf({ key, lastModified, etag }: Found): Seen {
  return [key, lastModified, etag];
}

// S3 dates a multipart upload from when it started, so a file can appear with an older time than
// files already reported. Recent files are remembered one by one instead of by the newest time.
// The floor only passes a file that is still waiting to be reported once it has been.
function windowOf(floor: string, seen: Seen[], waiting?: string): Watermark {
  const newestFirst = [...seen].sort((a, b) => compare(b[1], a[1]));
  let next = floor;
  const newest = newestFirst[0]?.[1];
  if (newest) next = later(next, lookbackFrom(newest));
  const oldestKept = newestFirst[maxSeenFiles - 1]?.[1];
  if (oldestKept) next = later(next, oldestKept);
  if (waiting && waiting < next) next = waiting;
  return { floor: next, seen: newestFirst.filter((item) => item[1] >= next) };
}

function upgraded(mark: NewestOnly, files: Found[]): Watermark {
  const keys = new Set(mark.keys);
  const reported = files.filter(
    ({ key, lastModified }) =>
      lastModified < mark.since || (lastModified === mark.since && keys.has(key)),
  );
  const floor = lookbackFrom(mark.since);
  return { floor, seen: reported.filter((file) => file.lastModified >= floor).map(seenOf) };
}

export async function pollObjects(input: {
  http: PluginHttp;
  connection: S3Connection;
  bucket: string;
  prefix: string;
  suffix: string;
  state: JsonValue;
  limit: number;
}): Promise<PollResult> {
  const { connection, bucket, suffix } = input;
  const files: Found[] = [];
  let token: string | null = null;
  let pages = 0;
  do {
    if (pages === maxPagesPerCheck) {
      throw new Error(
        `There are more than ${maxPagesPerCheck * maxKeysPerPage} files to look through, so new ones could be missed. Set a narrower prefix.`,
      );
    }
    const page = await listObjects(input.http, connection, {
      bucket,
      prefix: input.prefix,
      limit: maxKeysPerPage,
      token,
    });
    for (const { key, size, etag, lastModified } of page.objects) {
      if (!lastModified || key.endsWith("/") || !key.endsWith(suffix)) continue;
      files.push({ key, size, etag, lastModified });
    }
    token = page.nextToken;
    pages++;
  } while (token);

  const saved = watermarkOf(input.state);
  if (!saved) return { items: [], state: windowOf(epoch, files.map(seenOf)) };
  const mark = "since" in saved ? upgraded(saved, files) : saved;

  const known = new Set(mark.seen.map((item) => JSON.stringify(item)));
  const unseen = files
    .filter((file) => file.lastModified >= mark.floor && !known.has(JSON.stringify(seenOf(file))))
    .sort((a, b) => compare(a.lastModified, b.lastModified) || compare(a.key, b.key));
  const fresh = unseen.slice(0, input.limit);

  return {
    items: fresh.map((item) => ({
      bucket,
      ...item,
      url: objectUrlOf(connection, bucket, item.key),
    })),
    state: windowOf(
      mark.floor,
      [...mark.seen, ...fresh.map(seenOf)],
      unseen[input.limit]?.lastModified,
    ),
  };
}
