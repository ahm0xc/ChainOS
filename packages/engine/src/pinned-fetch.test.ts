import { afterAll, beforeAll, expect, test } from "bun:test";
import { createServer } from "node:net";
import type { AddressInfo, Server } from "node:net";

import { pinnedFetch } from "./pinned-fetch.ts";

let server: Server;
let origin = "";
let connections = 0;
const requests: string[] = [];

beforeAll(async () => {
  server = createServer((socket) => {
    connections++;
    let served = 0;
    socket.on("error", () => undefined);
    socket.on("data", (data) => {
      const line = data.toString().split("\r\n", 1)[0]!;
      requests.push(line);
      if (line.includes("/reset") && served > 0) return socket.resetAndDestroy();
      served++;
      socket.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

async function get(path: string, method = "GET", headers: Record<string, string> = {}) {
  const response = await pinnedFetch(new URL(path, origin), {
    method,
    headers,
    signal: AbortSignal.timeout(5000),
    allowPrivateNetwork: true,
  });
  const text = await response.text();
  await new Promise((resolve) => setTimeout(resolve, 10));
  return text;
}

test("requests to one host share a connection", async () => {
  connections = 0;
  for (let index = 0; index < 5; index++) expect(await get("/plain")).toBe("ok");
  expect(connections).toBe(1);
});

test("a request that sets its own framing headers gets a connection of its own", async () => {
  await get("/plain");
  connections = 0;
  await get("/plain", "GET", { "Transfer-Encoding": "identity" }).catch(() => undefined);
  expect(connections).toBe(1);
});

test("a connection that was closed while idle is replaced, but a POST is never sent twice", async () => {
  await get("/plain");
  expect(await get("/reset")).toBe("ok");
  await get("/plain");
  requests.length = 0;
  await expect(get("/reset", "POST")).rejects.toThrow("fetch failed");
  expect(requests).toHaveLength(1);
});
