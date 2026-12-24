import type { EngineLimits } from "../../types.ts";
import type { PluginFiles, PluginHttp } from "../contract.ts";
import type { FileValue } from "../files.ts";
import { childOf, escapeXml, parseXml } from "../xml.ts";
import { callS3 } from "./api.ts";
import type { S3Connection } from "./api.ts";
import { etagOf } from "./objects.ts";

const minPartBytes = 5 * 1024 * 1024;
const preferredPartBytes = 8 * 1024 * 1024;
const maxParts = 10_000;
const transferTimeoutMs = 120_000;

export async function putObject(options: {
  http: PluginHttp;
  connection: S3Connection;
  bucket: string;
  key: string;
  headers: Record<string, string>;
  bytes: Uint8Array;
}) {
  const response = await callS3(options.http, options.connection, {
    method: "PUT",
    bucket: options.bucket,
    key: options.key,
    headers: options.headers,
    body: options.bytes,
    timeoutMs: transferTimeoutMs,
  });
  return etagOf(response.headers.etag);
}

async function uploadParts(options: {
  http: PluginHttp;
  connection: S3Connection;
  files: PluginFiles;
  bucket: string;
  key: string;
  headers: Record<string, string>;
  file: FileValue;
  partBytes: number;
}) {
  const { http, connection, bucket, key, file } = options;
  const target = { bucket, key, timeoutMs: transferTimeoutMs };
  const created = await callS3(http, connection, {
    ...target,
    method: "POST",
    query: [["uploads", ""]],
    headers: options.headers,
    body: new Uint8Array(),
  });
  const uploadId = childOf(
    childOf(parseXml(String(created.body)), "InitiateMultipartUploadResult"),
    "UploadId",
  )?.text;
  if (!uploadId) throw new Error("The storage service did not start the upload. Try again.");
  const upload: [string, string] = ["uploadId", uploadId];
  try {
    const parts: string[] = [];
    let sent = 0;
    for await (const chunk of options.files.chunks(file, options.partBytes)) {
      const number = parts.length + 1;
      const response = await callS3(http, connection, {
        ...target,
        method: "PUT",
        query: [["partNumber", String(number)], upload],
        body: chunk,
      });
      const etag = response.headers.etag;
      if (!etag) throw new Error(`The storage service did not confirm part ${number}.`);
      parts.push(`<Part><PartNumber>${number}</PartNumber><ETag>${escapeXml(etag)}</ETag></Part>`);
      sent += chunk.byteLength;
    }
    if (sent !== file.size) {
      throw new Error(
        `${file.name || "The file"} was not uploaded, because ${sent} of its ${file.size} bytes could be read.`,
      );
    }
    const completed = await callS3(http, connection, {
      ...target,
      method: "POST",
      query: [upload],
      headers: { "Content-Type": "application/xml" },
      body: new TextEncoder().encode(
        `<CompleteMultipartUpload>${parts.join("")}</CompleteMultipartUpload>`,
      ),
    });
    const result = childOf(parseXml(String(completed.body)), "CompleteMultipartUploadResult");
    if (!result) throw new Error("The storage service did not finish the upload.");
    return etagOf(childOf(result, "ETag")?.text);
  } catch (error) {
    await callS3(http, connection, { ...target, method: "DELETE", query: [upload] }).catch(
      () => undefined,
    );
    throw error;
  }
}

export async function uploadFile(options: {
  http: PluginHttp;
  connection: S3Connection;
  files: PluginFiles;
  limits: EngineLimits;
  bucket: string;
  key: string;
  headers: Record<string, string>;
  file: FileValue;
}) {
  const { file, limits } = options;
  const partBytes = Math.min(preferredPartBytes, limits.maxHttpRequestBytes);
  if (file.size <= partBytes) {
    return putObject({ ...options, bytes: await options.files.bytes(file, partBytes) });
  }
  if (partBytes < minPartBytes || file.size > partBytes * maxParts) {
    throw new Error(`${file.name || "The file"} is too large to upload from this server.`);
  }
  return uploadParts({ ...options, partBytes });
}
