import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { sendHttpRequest } from "./http.ts";
import type { HttpRequestInput } from "./http.ts";

let server: ReturnType<typeof Bun.serve>;

const payload = new Uint8Array([0, 1, 2, 254, 255, 128]);
let counted = 0;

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
      if (url.pathname === "/moved") {
        const target = new URL("/echo", request.url);
        if (url.searchParams.has("away")) target.hostname = "localhost";
        return Response.redirect(target.toString(), Number(url.searchParams.get("status")));
      }
      if (url.pathname === "/counted") {
        counted++;
        return new Response(payload);
      }
      if (url.pathname === "/stall") {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(payload);
            },
          }),
        );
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

describe("http redirects with a body", () => {
  const post = { method: "POST", body: '{"token":"secret-body"}' };

  test("sends the body again on the same origin", async () => {
    const response = await sendHttpRequest(input("/moved?status=307", post));
    expect(response.body).toBe(post.body);
  });

  test("does not send the body to another origin", async () => {
    for (const status of [307, 308]) {
      await expect(sendHttpRequest(input(`/moved?status=${status}&away`, post))).rejects.toThrow(
        "its body is not sent to another site",
      );
    }
    await expect(
      sendHttpRequest(input("/moved?status=301&away", { ...post, method: "PUT" })),
    ).rejects.toThrow("its body is not sent to another site");
  });

  test("still follows a redirect that turns into a GET", async () => {
    const response = await sendHttpRequest(input("/moved?status=303&away", post));
    expect(response.status).toBe(200);
    expect(response.body).toBe("");
  });
});

describe("http retries and timeouts", () => {
  test("does not retry a response that is too large", async () => {
    counted = 0;
    await expect(
      sendHttpRequest(input("/counted", { maxResponseBytes: 3, retries: 3 })),
    ).rejects.toThrow("larger than");
    expect(counted).toBe(1);
  });

  test("does not retry a blocked host or a bad header", async () => {
    let checks = 0;
    const startedAt = performance.now();
    await expect(
      sendHttpRequest(
        input("/bytes", {
          retries: 3,
          allowHost: () => {
            checks++;
            throw new Error("Not this host.");
          },
        }),
      ),
    ).rejects.toThrow("Not this host.");
    await expect(
      sendHttpRequest(input("/bytes", { retries: 3, headers: { "bad header": "x" } })),
    ).rejects.toThrow("valid HTTP token");
    expect(checks).toBe(1);
    expect(performance.now() - startedAt).toBeLessThan(400);
  });

  test("says a stalled body timed out", async () => {
    await expect(sendHttpRequest(input("/stall", { timeoutMs: 1000 }))).rejects.toThrow(
      "took longer than 1 seconds",
    );
  });

  test("ends a streamed body that stops arriving", async () => {
    const { stream } = await sendHttpRequest(
      input("/stall", { timeoutMs: 1000, responseType: "stream" }),
    );
    const reader = stream!.getReader();
    expect((await reader.read()).value).toEqual(payload);
    await expect(reader.read()).rejects.toThrow("stopped arriving");
  });

  test("gives a whole streamed body to a slow reader", async () => {
    const { stream } = await sendHttpRequest(
      input("/bytes", { timeoutMs: 100, responseType: "stream" }),
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(payload);
  });
});
