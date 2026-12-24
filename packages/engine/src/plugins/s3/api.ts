import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";
import { childOf, parseXml } from "../xml.ts";
import { queryStringOf, signRequest, uriEncode } from "./sigv4.ts";
import type { QueryEntry, SigningCredentials } from "./sigv4.ts";

export const urlStyles = ["auto", "path", "virtual"] as const;

export type S3Connection = SigningCredentials & {
  endpoint: URL;
  isAws: boolean;
  urlStyle: (typeof urlStyles)[number];
  defaultBucket: string;
};

export type S3Request = {
  method?: "GET" | "PUT" | "POST" | "DELETE" | "HEAD";
  bucket?: string;
  key?: string;
  query?: QueryEntry[];
  headers?: Record<string, string>;
  body?: Uint8Array;
  timeoutMs?: number;
};

const regionPattern = /^[a-z0-9-]+$/i;
const bucketPattern = /^[A-Za-z0-9._-]{1,255}$/;
const virtualBucketPattern = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const awsHostPattern = /\.amazonaws\.com(\.cn)?$/i;

function endpointOf(raw: string, region: string) {
  if (!raw) {
    const domain = region.startsWith("cn-") ? "amazonaws.com.cn" : "amazonaws.com";
    return new URL(`https://s3.${region}.${domain}`);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${raw} is not a valid endpoint URL. Include https:// at the start.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("The endpoint URL must start with https:// or http://.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("The endpoint URL cannot contain a username, password, query or #.");
  }
  return url;
}

export function connectionOf(values: InstallValues | null | undefined): S3Connection {
  const accessKeyId = (values?.accessKeyId ?? "").trim();
  const secretAccessKey = (values?.secretAccessKey ?? "").trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("The plugin has no access key ID or secret access key.");
  }
  const region = (values?.region ?? "").trim() || "us-east-1";
  if (!regionPattern.test(region)) throw new Error(`${region} is not a valid region.`);
  const endpoint = endpointOf((values?.endpoint ?? "").trim(), region);
  return {
    accessKeyId,
    secretAccessKey,
    region,
    endpoint,
    isAws: awsHostPattern.test(endpoint.hostname),
    urlStyle: urlStyles.find((style) => style === values?.urlStyle) ?? "auto",
    defaultBucket: (values?.bucket ?? "").trim(),
  };
}

export function assertBucketName(bucket: string) {
  if (!bucketPattern.test(bucket) || bucket === "." || bucket === "..") {
    throw new Error(`${bucket} is not a bucket name. Use letters, numbers, dots, - and _.`);
  }
  return bucket;
}

export function urlOf(connection: S3Connection, bucket?: string, key?: string) {
  const { endpoint, urlStyle } = connection;
  const base = endpoint.pathname.replace(/\/+$/, "");
  const path = key === undefined ? "" : `/${uriEncode(key, true)}`;
  if (!bucket) return new URL(`${endpoint.origin}${base}/`);
  assertBucketName(bucket);
  const isVirtual =
    urlStyle === "virtual" ||
    (urlStyle === "auto" && connection.isAws && virtualBucketPattern.test(bucket));
  if (!isVirtual) return new URL(`${endpoint.origin}${base}/${bucket}${path}`);
  if (!virtualBucketPattern.test(bucket)) {
    throw new Error(`${bucket} cannot be part of a host name. Use the path-style URL setting.`);
  }
  return new URL(`${endpoint.protocol}//${bucket}.${endpoint.host}${base}${path || "/"}`);
}

export async function requestOf(
  connection: S3Connection,
  request: S3Request,
): Promise<PluginHttpRequest> {
  const method = request.method ?? "GET";
  const url = urlOf(connection, request.bucket, request.key);
  const headers = await signRequest({
    credentials: connection,
    method,
    url,
    query: request.query,
    headers: request.headers,
    payload: request.body,
    now: new Date(),
  });
  const search = queryStringOf(request.query ?? []);
  return {
    method,
    url: search ? `${url.toString()}?${search}` : url.toString(),
    headers,
    ...(request.body ? { bodyBytes: request.body } : {}),
    ...(request.timeoutMs ? { timeoutMs: request.timeoutMs } : {}),
    sameOrigin: true,
    failOnErrorStatus: false,
  };
}

export function errorOfXml(body: unknown) {
  if (typeof body !== "string" || !body.includes("<Error")) return null;
  const error = childOf(parseXml(body), "Error");
  if (!error) return null;
  return {
    code: childOf(error, "Code")?.text ?? "",
    message: childOf(error, "Message")?.text ?? "",
    region: childOf(error, "Region")?.text ?? "",
  };
}

export function failureOf(status: number, body: unknown) {
  const error = errorOfXml(body);
  if (error?.code) {
    const region = error.region ? ` The bucket is in region ${error.region}.` : "";
    return `The storage service rejected the request: ${error.code}: ${error.message}${region} (status ${status}).`;
  }
  if (status === 301) {
    return "The bucket is in another region or at another endpoint. Check the plugin's region (status 301).";
  }
  if (status === 403) {
    return "The storage service refused the request. Check the access key and what it may do (status 403).";
  }
  if (status === 404) return "The bucket or file was not found (status 404).";
  return `The storage service rejected the request with status ${status}.`;
}

export function assertSucceeded(response: HttpResponseOutput) {
  const embedded = errorOfXml(response.body);
  if (response.status >= 300 || embedded?.code) {
    throw new Error(failureOf(response.status, response.body));
  }
  return response;
}

export async function callS3(http: PluginHttp, connection: S3Connection, request: S3Request) {
  return assertSucceeded(await http.request(await requestOf(connection, request)));
}
