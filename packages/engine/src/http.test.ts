import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { sendHttpRequest } from "./http.ts";
import type { HttpRequestInput } from "./http.ts";

let server: ReturnType<typeof Bun.serve>;

const payload = new Uint8Array([0, 1, 2, 254, 255, 128]);

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/bytes")
        return new Response(payload, { headers: { "Content-Type": "application/octet-stream" } });
      if (url.pathname === "/missing") return Response.json({ error: "nope" }, { status: 404 });
      if (url.pathname === "/headers") return Response.json(Object.fromEntries(request.headers));
      if (url.pathname === "/redirect") {
        const target = new URL("/headers", request.url);
        if (url.searchParams.has("away")) target.hostname = "localhost";
        return Response.redirect(target.toString(), 302);
      }
      if (url.pathname === "/echo") {
        return new Response(new Uint8Array(await request.arrayBuffer()), {
          headers: { "X-Content-Type": request.headers.get("content-type") ?? "" },
        });
      }
      return new Response("plain text");
    },
  });
});

afterAll(() => server.stop(true));

function input(path: string, extra: Partial<HttpRequestInput> = {}): HttpRequestInput {
  return {
    method: "GET",
    url: `http://127.0.0.1:${server.port}${path}`,
    headers: {},
    body: null,
    timeoutMs: 5000,
    retries: 0,
    failOnErrorStatus: false,
    maxResponseBytes: 1024,
    allowPrivateNetwork: true,
    ...extra,
  };
}

describe("http bytes", () => {
  test("returns the exact bytes when asked for bytes", async () => {
    const response = await sendHttpRequest(input("/bytes", { responseType: "bytes" }));
    expect(response.bytes).toEqual(payload);
    expect(response.body).toBe("");
  });

  test("still decodes text by default", async () => {
    const response = await sendHttpRequest(input("/bytes"));
    expect(response.bytes).toBeNull();
    expect(typeof response.body).toBe("string");
  });

  test("parses an error body even when bytes were requested", async () => {
    const response = await sendHttpRequest(input("/missing", { responseType: "bytes" }));
    expect(response.status).toBe(404);
    expect(response.bytes).toBeNull();
    expect(response.body).toEqual({ error: "nope" });
  });

  test("sends raw bytes as the request body", async () => {
    const response = await sendHttpRequest(
      input("/echo", {
        method: "POST",
        body: payload,
        headers: { "Content-Type": "application/x-test" },
        responseType: "bytes",
      }),
    );
    expect(response.bytes).toEqual(payload);
    expect(response.headers["x-content-type"]).toBe("application/x-test");
  });

  test("sends the body of a DELETE request", async () => {
    const response = await sendHttpRequest(
      input("/echo", {
        method: "DELETE",
        body: '{"prefixes":["a.txt"]}',
        headers: { "Content-Type": "application/json" },
      }),
    );
    expect(response.body).toBe('{"prefixes":["a.txt"]}');
  });

  test("refuses a response over the limit", async () => {
    await expect(
      sendHttpRequest(input("/bytes", { responseType: "bytes", maxResponseBytes: 3 })),
    ).rejects.toThrow("larger than");
  });
});

describe("http redirects", () => {
  const headers = { "X-Api-Key": "secret-key", Authorization: "Bearer token", Accept: "text/html" };

  test("keeps every header on the same origin", async () => {
    const { body } = await sendHttpRequest(input("/redirect", { headers }));
    expect(body).toMatchObject({ "x-api-key": "secret-key", accept: "text/html" });
  });

  test("leaves credentials behind when another origin answers", async () => {
    const { body } = await sendHttpRequest(input("/redirect?away", { headers }));
    expect(body).toMatchObject({ accept: "text/html" });
    expect(body).not.toHaveProperty("x-api-key");
    expect(body).not.toHaveProperty("authorization");
  });
});
