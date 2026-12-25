import { Agent as HttpAgent, request as requestHttp } from "node:http";
import type { IncomingMessage, RequestOptions } from "node:http";
import { Agent as HttpsAgent, request as requestHttps } from "node:https";
import type { LookupFunction } from "node:net";
import { Readable } from "node:stream";
import type { Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

import { resolveAllowedAddress } from "./network-guard.ts";

export type PinnedFetchInit = {
  method: string;
  headers: Record<string, string>;
  body?: string | Uint8Array;
  signal: AbortSignal;
  allowPrivateNetwork: boolean;
};

const defaultHeaders: Record<string, string> = {
  accept: "*/*",
  "accept-encoding": "gzip, deflate, br",
  "user-agent": process.versions.bun ? `Bun/${process.versions.bun}` : "node",
};

const decoders: Record<string, () => Transform> = {
  gzip: createGunzip,
  "x-gzip": createGunzip,
  deflate: createInflate,
  br: createBrotliDecompress,
};

const bodylessStatuses = new Set([101, 103, 204, 205, 304]);

// The hostname is resolved and checked inside the connection's own lookup, so the address that
// passed the private-network check is the one dialled and DNS rebinding cannot swap it afterwards.
function pinnedLookup(allowPrivateNetwork: boolean): LookupFunction {
  return (hostname, options, callback) => {
    resolveAllowedAddress(hostname.replace(/\.$/, ""), allowPrivateNetwork).then(
      ({ address, family }) => {
        if (options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      },
      (error: Error) => callback(Object.assign(error, { code: "EBLOCKED" }), "", 0),
    );
  };
}

const idleSocketMs = 4000;
const maxIdleSocketsPerHost = 8;

// A connection is checked when it is opened, so each set of network rules has connections of its own.
function createAgents(allowPrivateNetwork: boolean) {
  const options = {
    keepAlive: true,
    timeout: idleSocketMs,
    maxFreeSockets: maxIdleSocketsPerHost,
    lookup: pinnedLookup(allowPrivateNetwork),
  };
  return { http: new HttpAgent(options), https: new HttpsAgent(options) };
}

const agents = { public: createAgents(false), any: createAgents(true) };

// These headers decide where a request ends. With a wrong one, the rest of it could be read as the
// next request on a shared connection, which can belong to someone else.
const framingHeaders = new Set([
  "connection",
  "content-length",
  "expect",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const repeatableMethods = new Set(["GET", "HEAD", "OPTIONS", "PUT", "DELETE"]);

function agentOf(url: URL, init: PinnedFetchInit) {
  if (Object.keys(init.headers).some((name) => framingHeaders.has(name.toLowerCase())))
    return false;
  const { http, https } = init.allowPrivateNetwork ? agents.any : agents.public;
  return url.protocol === "https:" ? https : http;
}

function withDefaults(headers: Record<string, string>, body: string | Uint8Array | undefined) {
  const present = new Set(Object.keys(headers).map((name) => name.toLowerCase()));
  const merged = { ...headers };
  for (const [name, value] of Object.entries(defaultHeaders)) {
    if (!present.has(name)) merged[name] = value;
  }
  if (body !== undefined && !present.has("content-length") && !present.has("transfer-encoding")) {
    merged["content-length"] = String(Buffer.byteLength(body));
  }
  return merged;
}

function decodedBody(message: IncomingMessage, headers: Headers): Readable {
  const decoder = decoders[headers.get("content-encoding")?.trim().toLowerCase() ?? ""];
  if (!decoder) return message;
  headers.delete("content-encoding");
  headers.delete("content-length");
  const stream = decoder();
  message.on("error", (error) => stream.destroy(error));
  return message.pipe(stream);
}

function headersOf(message: IncomingMessage) {
  const headers = new Headers();
  for (let index = 0; index < message.rawHeaders.length; index += 2) {
    headers.append(message.rawHeaders[index]!, message.rawHeaders[index + 1]!);
  }
  return headers;
}

function send(url: URL, init: PinnedFetchInit, agent: HttpAgent | false): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (init.signal.aborted) return reject(init.signal.reason);
    const options: RequestOptions = {
      method: init.method,
      headers: withDefaults(init.headers, init.body),
      agent,
      lookup: pinnedLookup(init.allowPrivateNetwork),
      signal: init.signal,
    };
    const open = url.protocol === "https:" ? requestHttps : requestHttp;
    const request = open(url, options, (message) => {
      const status = message.statusCode ?? 0;
      const headers = headersOf(message);
      if (bodylessStatuses.has(status) || init.method === "HEAD") {
        message.resume();
        return resolve(new Response(null, { status, headers }));
      }
      const body = Readable.toWeb(
        decodedBody(message, headers),
      ) as unknown as ReadableStream<Uint8Array>;
      resolve(new Response(body, { status, statusText: message.statusMessage, headers }));
    });
    request.on("error", (error: NodeJS.ErrnoException) => {
      if (init.signal.aborted) return reject(init.signal.reason);
      // The other side can close an idle connection just as it is used again.
      const isStale = agent && request.reusedSocket && error.code === "ECONNRESET";
      if (isStale && repeatableMethods.has(init.method)) {
        return resolve(send(url, init, false));
      }
      reject(new Error("fetch failed", { cause: error }));
    });
    request.end(init.body);
  });
}

export function pinnedFetch(url: URL, init: PinnedFetchInit): Promise<Response> {
  return send(url, init, agentOf(url, init));
}
