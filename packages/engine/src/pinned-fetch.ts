import { request as requestHttp } from "node:http";
import type { IncomingMessage, RequestOptions } from "node:http";
import { request as requestHttps } from "node:https";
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

export function pinnedFetch(url: URL, init: PinnedFetchInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (init.signal.aborted) return reject(init.signal.reason);
    const options: RequestOptions = {
      method: init.method,
      headers: withDefaults(init.headers, init.body),
      agent: false,
      lookup: pinnedLookup(init.allowPrivateNetwork),
      signal: init.signal,
    };
    const send = url.protocol === "https:" ? requestHttps : requestHttp;
    const request = send(url, options, (message) => {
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
    request.on("error", (error) =>
      reject(
        init.signal.aborted ? init.signal.reason : new Error("fetch failed", { cause: error }),
      ),
    );
    request.end(init.body);
  });
}
