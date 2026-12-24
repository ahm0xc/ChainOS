import type { JsonValue } from "../../graph.ts";
import type { PluginHttp, PollResult } from "../contract.ts";
import type { S3Connection } from "./api.ts";
import { listObjects, maxKeysPerPage, objectUrlOf } from "./objects.ts";

export const maxPagesPerCheck = 20;

type Watermark = { since: string; keys: string[] };

type Found = { key: string; size: number; etag: string | null; lastModified: string };

const epoch = new Date(0).toISOString();

function watermarkOf(state: JsonValue): Watermark | null {
  if (!state || typeof state !== "object" || Array.isArray(state)) return null;
  return typeof state.since === "string" && Array.isArray(state.keys) ? (state as Watermark) : null;
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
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
  const mark = watermarkOf(input.state);
  const seen = new Set(mark?.keys);
  let fresh: Found[] = [];
  let newest: Watermark = { since: epoch, keys: [] };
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
      if (!mark) {
        if (lastModified > newest.since) newest = { since: lastModified, keys: [key] };
        else if (lastModified === newest.since) newest.keys.push(key);
      } else if (lastModified > mark.since || (lastModified === mark.since && !seen.has(key))) {
        fresh.push({ key, size, etag, lastModified });
      }
    }
    fresh = fresh
      .sort((a, b) => compare(a.lastModified, b.lastModified) || compare(a.key, b.key))
      .slice(0, input.limit);
    token = page.nextToken;
    pages++;
  } while (token);

  if (!mark) return { items: [], state: newest };
  const last = fresh.at(-1);
  if (!last) return { items: [], state: mark };
  const atLast = fresh.filter((item) => item.lastModified === last.lastModified);
  return {
    items: fresh.map((item) => ({
      bucket,
      ...item,
      url: objectUrlOf(connection, bucket, item.key),
    })),
    state: {
      since: last.lastModified,
      keys: [
        ...(last.lastModified === mark.since ? mark.keys : []),
        ...atLast.map((item) => item.key),
      ],
    },
  };
}
