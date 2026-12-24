import type { HttpResponseOutput } from "../../http.ts";
import type { PluginHttp } from "../contract.ts";
import { childOf, childrenOf, escapeXml, parseXml } from "../xml.ts";
import { callS3, urlOf } from "./api.ts";
import type { S3Connection } from "./api.ts";
import { md5Base64 } from "./md5.ts";
import type { QueryEntry } from "./sigv4.ts";

export const maxKeysPerPage = 1000;

const deleteBatch = 1000;
const metadataPrefix = "x-amz-meta-";

export function etagOf(value: string | null | undefined) {
  return value ? value.replace(/^"|"$/g, "") : null;
}

export function objectUrlOf(connection: S3Connection, bucket: string, key: string) {
  return urlOf(connection, bucket, key).toString();
}

export function isoOf(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function detailsOf(response: HttpResponseOutput) {
  const { headers } = response;
  return {
    contentType: headers["content-type"] ?? null,
    etag: etagOf(headers.etag),
    lastModified: isoOf(headers["last-modified"]),
    metadata: Object.fromEntries(
      Object.entries(headers)
        .filter(([name]) => name.startsWith(metadataPrefix))
        .map(([name, value]) => [name.slice(metadataPrefix.length), value]),
    ),
  };
}

function rootOf(body: unknown, name: string) {
  const root = typeof body === "string" ? childOf(parseXml(body), name) : null;
  if (!root) {
    throw new Error(
      "The storage service did not answer with S3 XML. Check the plugin's endpoint URL.",
    );
  }
  return root;
}

export async function listObjects(
  http: PluginHttp,
  connection: S3Connection,
  options: {
    bucket: string;
    prefix?: string;
    delimiter?: string;
    limit: number;
    token?: string | null;
  },
) {
  const query: QueryEntry[] = [
    ["list-type", "2"],
    ["max-keys", String(options.limit)],
  ];
  if (options.prefix) query.push(["prefix", options.prefix]);
  if (options.delimiter) query.push(["delimiter", options.delimiter]);
  if (options.token) query.push(["continuation-token", options.token]);
  const response = await callS3(http, connection, { bucket: options.bucket, query });
  const result = rootOf(response.body, "ListBucketResult");
  const truncated = childOf(result, "IsTruncated")?.text === "true";
  const nextToken = truncated ? (childOf(result, "NextContinuationToken")?.text ?? null) : null;
  if (truncated && !nextToken) {
    throw new Error("The storage service cut the list short without saying how to continue it.");
  }
  return {
    objects: childrenOf(result, "Contents").map((item) => ({
      key: childOf(item, "Key")?.text ?? "",
      size: Number(childOf(item, "Size")?.text ?? 0),
      etag: etagOf(childOf(item, "ETag")?.text),
      lastModified: isoOf(childOf(item, "LastModified")?.text),
    })),
    folders: childrenOf(result, "CommonPrefixes").map(
      (item) => childOf(item, "Prefix")?.text ?? "",
    ),
    nextToken,
  };
}

export async function listBuckets(http: PluginHttp, connection: S3Connection) {
  const response = await callS3(http, connection, {});
  const result = rootOf(response.body, "ListAllMyBucketsResult");
  return childrenOf(childOf(result, "Buckets"), "Bucket").map((item) => ({
    name: childOf(item, "Name")?.text ?? "",
    createdAt: isoOf(childOf(item, "CreationDate")?.text),
  }));
}

export async function copyObject(
  http: PluginHttp,
  connection: S3Connection,
  from: { bucket: string; key: string },
  to: { bucket: string; key: string },
  source: string,
) {
  const response = await callS3(http, connection, {
    method: "PUT",
    bucket: to.bucket,
    key: to.key,
    headers: { "x-amz-copy-source": source },
    body: new Uint8Array(),
    timeoutMs: 120_000,
  });
  const result = rootOf(response.body, "CopyObjectResult");
  return {
    bucket: to.bucket,
    key: to.key,
    sourceBucket: from.bucket,
    sourceKey: from.key,
    etag: etagOf(childOf(result, "ETag")?.text),
    url: objectUrlOf(connection, to.bucket, to.key),
  };
}

function textElementOf(value: string) {
  return escapeXml(value).replace(/\r/g, "&#13;").replace(/\n/g, "&#10;");
}

export async function deleteObjects(
  http: PluginHttp,
  connection: S3Connection,
  bucket: string,
  keys: string[],
) {
  const deleted: string[] = [];
  const failed: { key: string; code: string; message: string }[] = [];
  for (let start = 0; start < keys.length; start += deleteBatch) {
    const objects = keys
      .slice(start, start + deleteBatch)
      .map((key) => `<Object><Key>${textElementOf(key)}</Key></Object>`);
    const body = new TextEncoder().encode(
      `<?xml version="1.0" encoding="UTF-8"?><Delete>${objects.join("")}</Delete>`,
    );
    const response = await callS3(http, connection, {
      method: "POST",
      bucket,
      query: [["delete", ""]],
      headers: { "Content-MD5": md5Base64(body), "Content-Type": "application/xml" },
      body,
    });
    const result = rootOf(response.body, "DeleteResult");
    for (const item of childrenOf(result, "Deleted")) {
      deleted.push(childOf(item, "Key")?.text ?? "");
    }
    for (const item of childrenOf(result, "Error")) {
      failed.push({
        key: childOf(item, "Key")?.text ?? "",
        code: childOf(item, "Code")?.text ?? "",
        message: childOf(item, "Message")?.text ?? "",
      });
    }
  }
  return { deleted, failed };
}
