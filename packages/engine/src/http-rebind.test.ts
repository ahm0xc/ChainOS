import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { gzipSync } from "node:zlib";

import type { HttpRequestInput } from "./http.ts";

const realDns = await import("node:dns/promises");
const realLookup = realDns.lookup;
const answers: { address: string; family: number }[][] = [];
const resolutions: string[] = [];

mock.module("node:dns/promises", () => {
  const lookup = (host: string, options?: object) => {
    if (!host.endsWith(".example")) return realLookup(host, options as never);
    resolutions.push(host);
    const next = answers.shift();
    if (!next) return Promise.reject(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }));
    return Promise.resolve(next);
  };
  return { ...realDns, lookup, default: { ...realDns, lookup } };
});

const { sendHttpRequest } = await import("./http.ts");

let server: ReturnType<typeof Bun.serve>;
let hits = 0;
let seen: Headers = new Headers();

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(request) {
      hits++;
      seen = request.headers;
      const url = new URL(request.url);
      if (url.pathname === "/gzip") {
        return new Response(gzipSync(JSON.stringify({ ok: true })), {
          headers: { "content-encoding": "gzip", "content-type": "application/json" },
        });
      }
      return new Response("pong");
    },
  });
});

afterAll(() => server.stop(true));

beforeEach(() => {
  answers.length = 0;
  resolutions.length = 0;
  hits = 0;
  seen = new Headers();
});

function input(url: string, extra: Partial<HttpRequestInput> = {}): HttpRequestInput {
  return {
    method: "GET",
    url,
    headers: {},
    body: null,
    timeoutMs: 5000,
    retries: 0,
    failOnErrorStatus: false,
    maxResponseBytes: 1024,
    allowPrivateNetwork: false,
    ...extra,
  };
}

const publicAnswer = [{ address: "203.0.113.10", family: 4 }];
const loopbackAnswer = [{ address: "127.0.0.1", family: 4 }];

describe("http dns rebinding", () => {
  test("does not connect when the second resolution flips to a private address", async () => {
    answers.push(publicAnswer, loopbackAnswer);
    const failure = await sendHttpRequest(
      input(`http://rebind.example:${server.port}/metadata`),
    ).catch((error: Error) => error);
    expect((failure as Error).message).toContain(
      "blocked because it is a private or local address",
    );
    expect(resolutions.length).toBe(2);
    expect(hits).toBe(0);
  });

  test("connects to the resolved address and keeps Host on the hostname", async () => {
    answers.push(loopbackAnswer, loopbackAnswer);
    const response = await sendHttpRequest(
      input(`http://allowed.example:${server.port}/ping`, { allowPrivateNetwork: true }),
    );
    expect(response.status).toBe(200);
    expect(response.body).toBe("pong");
    expect(seen.get("host")).toBe(`allowed.example:${server.port}`);
    expect(seen.get("user-agent")).toStartWith("Bun/");
    expect(seen.get("accept")).toBe("*/*");
  });

  test("keeps a caller's own headers and decodes compressed responses", async () => {
    answers.push(loopbackAnswer, loopbackAnswer);
    const response = await sendHttpRequest(
      input(`http://allowed.example:${server.port}/gzip`, {
        allowPrivateNetwork: true,
        headers: { "User-Agent": "chainos-test" },
      }),
    );
    expect(response.body).toEqual({ ok: true });
    expect(response.headers["content-encoding"]).toBeUndefined();
    expect(seen.get("user-agent")).toBe("chainos-test");
  });
});
