import { readChunks } from "@repo/engine";
import { AwsClient } from "aws4fetch";

import { runPrefixOf } from "./blob-store";
import type { BlobStore, StoredRun } from "./blob-store";
import type { S3Config } from "./config";

// The smallest part S3 accepts, to keep memory low on small boards. Up to two parts are held at once.
const partBytes = 5 * 1024 * 1024;
const maxListPages = 20;
const signedUrlSeconds = 2 * 24 * 60 * 60;

function baseUrlOf(config: S3Config) {
  if (!config.endpoint) return `https://${config.bucket}.s3.${config.region}.amazonaws.com`;
  if (config.forcePathStyle) return `${config.endpoint}/${config.bucket}`;
  const url = new URL(config.endpoint);
  url.hostname = `${config.bucket}.${url.hostname}`;
  return url.toString().replace(/\/+$/, "");
}

function tagOf(xml: string, name: string) {
  return new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? null;
}

function failureOf(status: number, xml: string) {
  const code = tagOf(xml, "Code");
  const message = tagOf(xml, "Message");
  const detail = [code, message].filter(Boolean).join(": ");
  return new Error(
    detail
      ? `The S3 storage rejected the request: ${detail} (status ${status}).`
      : `The S3 storage rejected the request with status ${status}.`,
  );
}

export function createS3Store(config: S3Config): BlobStore {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: config.region,
    retries: 3,
  });
  const base = baseUrlOf(config);

  function objectUrl(key: string, query = "") {
    const path = key.split("/").map(encodeURIComponent).join("/");
    return `${base}/${path}${query ? `?${query}` : ""}`;
  }

  async function send(url: string, init: RequestInit = {}, allowMissing = false) {
    let response: Response;
    try {
      response = await client.fetch(url, init);
    } catch (error) {
      const cause = error instanceof Error ? (error.cause ?? error) : error;
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`The S3 storage at ${new URL(base).host} could not be reached: ${reason}`);
    }
    if (response.ok || (allowMissing && response.status === 404)) return response;
    throw failureOf(response.status, await response.text().catch(() => ""));
  }

  async function put(key: string, bytes: Uint8Array) {
    await send(objectUrl(key), { method: "PUT", body: new Uint8Array(bytes) });
    return bytes.byteLength;
  }

  async function putInParts(key: string, first: Uint8Array[], rest: AsyncGenerator<Uint8Array>) {
    const started = await send(objectUrl(key, "uploads"), { method: "POST" });
    const uploadId = tagOf(await started.text(), "UploadId");
    if (!uploadId) throw new Error("The S3 storage did not start the upload.");
    const upload = `uploadId=${encodeURIComponent(uploadId)}`;
    const tags: string[] = [];
    let size = 0;

    async function putPart(bytes: Uint8Array) {
      const response = await send(objectUrl(key, `partNumber=${tags.length + 1}&${upload}`), {
        method: "PUT",
        body: new Uint8Array(bytes),
      });
      await response.body?.cancel();
      tags.push(response.headers.get("etag") ?? "");
      size += bytes.byteLength;
    }

    try {
      for (const part of first) await putPart(part);
      for await (const part of rest) await putPart(part);
      const parts = tags
        .map(
          (tag, index) => `<Part><PartNumber>${index + 1}</PartNumber><ETag>${tag}</ETag></Part>`,
        )
        .join("");
      const completed = await send(objectUrl(key, upload), {
        method: "POST",
        headers: { "Content-Type": "application/xml" },
        body: `<CompleteMultipartUpload>${parts}</CompleteMultipartUpload>`,
      });
      // S3 can answer 200 and still report a failure in the body.
      const xml = await completed.text();
      if (xml.includes("<Error>")) throw failureOf(completed.status, xml);
      return size;
    } catch (error) {
      await send(objectUrl(key, upload), { method: "DELETE" }).catch(() => undefined);
      throw error;
    }
  }

  async function keysUnder(prefix: string) {
    const keys: string[] = [];
    let token: string | null = null;
    for (let page = 0; page < maxListPages; page++) {
      const query = new URLSearchParams({ "list-type": "2", prefix });
      if (token) query.set("continuation-token", token);
      const xml = await (await send(`${base}?${query.toString()}`)).text();
      for (const match of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) {
        if (match[1]) keys.push(match[1]);
      }
      token = tagOf(xml, "NextContinuationToken");
      if (!token) break;
    }
    return keys;
  }

  return {
    async write(key, content) {
      if (content instanceof Uint8Array) return put(key, content);
      const parts = readChunks(content, partBytes);
      try {
        const first = await parts.next();
        if (first.done) return await put(key, new Uint8Array());
        const second = await parts.next();
        if (second.done) return await put(key, first.value);
        return await putInParts(key, [first.value, second.value], parts);
      } finally {
        await parts.return(undefined).catch(() => undefined);
      }
    },
    async read(key) {
      const response = await send(objectUrl(key), {}, true);
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      return response.body ?? new Response(new Uint8Array()).body;
    },
    // Signed from the start of the day, so the address stays the same all day and browsers can keep the file.
    async signedUrl(key, mimeType) {
      const query = new URLSearchParams({
        "X-Amz-Expires": String(signedUrlSeconds),
        "response-content-type": mimeType,
      });
      const datetime = `${new Date().toISOString().slice(0, 10).replace(/-/g, "")}T000000Z`;
      const signed = await client.sign(objectUrl(key, query.toString()), {
        aws: { signQuery: true, datetime },
      });
      return signed.url;
    },
    async remove(key) {
      const response = await send(objectUrl(key), { method: "DELETE" }, true);
      await response.body?.cancel();
    },
    async deleteRun(run) {
      for (const key of await keysUnder(`${runPrefixOf(run)}/`)) {
        const response = await send(objectUrl(key), { method: "DELETE" }, true);
        await response.body?.cancel();
      }
    },
    async listRuns() {
      const runs = new Map<string, StoredRun>();
      for (const key of await keysUnder("")) {
        const [projectId, runId] = key.split("/");
        if (projectId && runId) runs.set(`${projectId}/${runId}`, { projectId, runId });
      }
      return [...runs.values()];
    },
  };
}
