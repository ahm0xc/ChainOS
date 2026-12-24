export type SigningCredentials = {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
};

export type QueryEntry = [name: string, value: string];

const algorithm = "AWS4-HMAC-SHA256";
const service = "s3";
const unsignedPayload = "UNSIGNED-PAYLOAD";

const encoder = new TextEncoder();

export function uriEncode(value: string, keepSlash = false) {
  const encoded = encodeURIComponent(value.replace(/\p{Surrogate}/gu, "\uFFFD")).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return keepSlash ? encoded.replace(/%2F/g, "/") : encoded;
}

export function queryStringOf(query: QueryEntry[]) {
  return query
    .map(([name, value]) => [uriEncode(name), uriEncode(value)] as const)
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
}

function hexOf(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(data: string | Uint8Array) {
  const bytes = typeof data === "string" ? encoder.encode(data) : new Uint8Array(data);
  return hexOf(await crypto.subtle.digest("SHA-256", bytes));
}

async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, data: string) {
  const imported = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", imported, encoder.encode(data));
}

function timestampOf(now: Date) {
  return now.toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function scopeOf(timestamp: string, region: string) {
  return `${timestamp.slice(0, 8)}/${region}/${service}/aws4_request`;
}

async function signatureOf(options: {
  credentials: SigningCredentials;
  timestamp: string;
  method: string;
  path: string;
  query: string;
  headers: [string, string][];
  payloadHash: string;
}) {
  const { credentials, timestamp, headers } = options;
  const canonical = [
    options.method,
    options.path,
    options.query,
    ...headers.map(([name, value]) => `${name}:${value}`),
    "",
    headers.map(([name]) => name).join(";"),
    options.payloadHash,
  ].join("\n");
  const toSign = [
    algorithm,
    timestamp,
    scopeOf(timestamp, credentials.region),
    await sha256Hex(canonical),
  ].join("\n");
  let key = await hmac(encoder.encode(`AWS4${credentials.secretAccessKey}`), timestamp.slice(0, 8));
  for (const part of [credentials.region, service, "aws4_request"]) key = await hmac(key, part);
  return hexOf(await hmac(key, toSign));
}

function canonicalHeadersOf(headers: Record<string, string>): [string, string][] {
  return Object.entries(headers)
    .map(([name, value]): [string, string] => [
      name.toLowerCase(),
      value.trim().replace(/ {2,}/g, " "),
    ])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export async function signRequest(options: {
  credentials: SigningCredentials;
  method: string;
  url: URL;
  query?: QueryEntry[];
  headers?: Record<string, string>;
  payload?: string | Uint8Array;
  now: Date;
}) {
  const { credentials, url } = options;
  const timestamp = timestampOf(options.now);
  const payloadHash = await sha256Hex(options.payload ?? "");
  const headers = {
    ...options.headers,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": timestamp,
  };
  const signed = canonicalHeadersOf({ ...headers, host: url.host });
  const signature = await signatureOf({
    credentials,
    timestamp,
    method: options.method,
    path: url.pathname,
    query: queryStringOf(options.query ?? []),
    headers: signed,
    payloadHash,
  });
  const names = signed.map(([name]) => name).join(";");
  return {
    ...headers,
    Authorization: `${algorithm} Credential=${credentials.accessKeyId}/${scopeOf(timestamp, credentials.region)}, SignedHeaders=${names}, Signature=${signature}`,
  };
}

export async function presignUrl(options: {
  credentials: SigningCredentials;
  method: "GET" | "PUT";
  url: URL;
  expiresIn: number;
  now: Date;
}) {
  const { credentials, url } = options;
  const timestamp = timestampOf(options.now);
  const query = queryStringOf([
    ["X-Amz-Algorithm", algorithm],
    ["X-Amz-Credential", `${credentials.accessKeyId}/${scopeOf(timestamp, credentials.region)}`],
    ["X-Amz-Date", timestamp],
    ["X-Amz-Expires", String(options.expiresIn)],
    ["X-Amz-SignedHeaders", "host"],
  ]);
  const signature = await signatureOf({
    credentials,
    timestamp,
    method: options.method,
    path: url.pathname,
    query,
    headers: [["host", url.host]],
    payloadHash: unsignedPayload,
  });
  return `${url.origin}${url.pathname}?${query}&X-Amz-Signature=${signature}`;
}
