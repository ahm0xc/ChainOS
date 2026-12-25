import { afterEach, describe, expect, test } from "bun:test";
import { createServer } from "node:net";
import type { Server, Socket } from "node:net";
import { createServer as createTlsServer, TLSSocket } from "node:tls";

import { createPluginNet } from "./plugins/context.ts";
import type { PluginSocket } from "./plugins/contract.ts";
import { openSocket } from "./socket.ts";
import type { OpenSocketInput } from "./socket.ts";
import { defaultLimits } from "./types.ts";

const key = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg4QlxFkvpea3YdzjW
t3fpDfEPwPbxhxdEZjTKHeoA1yGhRANCAASvk5mpXT/aWyiJ3QkADD3+AejsFsld
FzYI4b/ldRvPcRt45CL7hSFaXEEabPPgilMvjsxdCvNUs4kTzF3jKq4J
-----END PRIVATE KEY-----`;

const cert = `-----BEGIN CERTIFICATE-----
MIIBejCCASCgAwIBAgIUEY+j6t8WzEwWXhI+Wm7QMTtsJK8wCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIyMzA2MDkwMFoYDzIxMjYxMTI5
MDYwOTAwWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAASvk5mpXT/aWyiJ3QkADD3+AejsFsldFzYI4b/ldRvPcRt45CL7hSFa
XEEabPPgilMvjsxdCvNUs4kTzF3jKq4Jo04wTDAdBgNVHQ4EFgQUUTOqplSA9hZ5
L72+L3kQFeP3YOYwDwYDVR0TAQH/BAUwAwEB/zAaBgNVHREEEzARgglsb2NhbGhv
c3SHBH8AAAEwCgYIKoZIzj0EAwIDSAAwRQIhAOCy3ZU0lHHL7/5mKjtjHgZAQV4T
rr375v2wS4iMQf4wAiBGG4RkvUeNg6qpl/CkBRKiupnZjedPY3UDj8BWcrqlow==
-----END CERTIFICATE-----`;

const privateLimits = { ...defaultLimits, allowPrivateNetwork: true };
const servers: Server[] = [];
const sockets: PluginSocket[] = [];

afterEach(() => {
  for (const socket of sockets.splice(0)) socket.close();
  for (const server of servers.splice(0)) server.close();
});

function listen(server: Server) {
  servers.push(server);
  return new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function echo(socket: Socket) {
  socket.on("data", (data) => {
    if (data.toString() === "bye") socket.end("closing");
    else socket.write(data);
  });
  socket.on("error", () => {});
}

async function open(input: Partial<OpenSocketInput> & { port: number }) {
  const socket = await openSocket({
    host: "127.0.0.1",
    tls: false,
    timeoutMs: 5000,
    maxBufferedBytes: 1024 * 1024,
    allowPrivateNetwork: true,
    ...input,
  });
  sockets.push(socket);
  return socket;
}

async function readText(socket: PluginSocket) {
  const chunk = await socket.read();
  return chunk === null ? null : new TextDecoder().decode(chunk);
}

describe("plugin net guard", () => {
  const net = (hosts: string[] | null, limits = defaultLimits) =>
    createPluginNet({ pluginName: "iCloud Mail", hosts, limits });

  test("only allows the plugin's hosts", async () => {
    await expect(
      net(["imap.mail.me.com", "smtp.mail.me.com"]).connect({
        host: "evil.example.com",
        port: 993,
        tls: true,
      }),
    ).rejects.toThrow(
      "The connection to evil.example.com was blocked because iCloud Mail may only connect to imap.mail.me.com and smtp.mail.me.com.",
    );
  });

  test("only allows mail ports", async () => {
    await expect(
      net(["imap.mail.me.com"]).connect({ host: "imap.mail.me.com", port: 22, tls: false }),
    ).rejects.toThrow("may only connect on ports 143, 465, 587 and 993");
  });

  test("blocks private and local addresses", async () => {
    for (const host of ["127.0.0.1", "localhost", "10.0.0.8", "[::1]", "169.254.169.254"]) {
      await expect(net([host]).connect({ host, port: 993, tls: true })).rejects.toThrow(
        "blocked because it is a private or local address",
      );
    }
  });

  test("gives no sockets to a plugin without named hosts", async () => {
    for (const hosts of [null, ["*"]]) {
      await expect(
        net(hosts).connect({ host: "imap.mail.me.com", port: 993, tls: true }),
      ).rejects.toThrow("may only connect to no servers");
    }
  });

  const redisNet = (limits = defaultLimits) =>
    createPluginNet({
      pluginName: "Redis",
      hosts: [],
      limits,
      net: { anyHost: true, minPort: 1024 },
    });

  test("lets a plugin with net rules use any host on high ports", async () => {
    const port = await listen(createServer(echo));
    const socket = await redisNet(privateLimits).connect({ host: "127.0.0.1", port, tls: false });
    sockets.push(socket);
    await socket.write("ping");
    expect(await readText(socket)).toBe("ping");
  });

  test("keeps low ports closed to a plugin with net rules", async () => {
    for (const port of [25, 143, 587, 993, 1023, 65_536]) {
      await expect(
        redisNet().connect({ host: "cache.example.com", port, tls: false }),
      ).rejects.toThrow("because Redis may only connect on ports 1024 to 65535");
    }
  });

  test("net rules do not open private addresses", async () => {
    for (const host of ["127.0.0.1", "localhost", "10.0.0.8", "[::1]", "169.254.169.254"]) {
      await expect(redisNet().connect({ host, port: 6379, tls: false })).rejects.toThrow(
        "blocked because it is a private or local address",
      );
    }
  });

  test("other plugins stay on their hosts and mail ports", async () => {
    await expect(
      net(["imap.mail.me.com"]).connect({ host: "imap.mail.me.com", port: 6379, tls: false }),
    ).rejects.toThrow("plugins may only connect on ports 143, 465, 587 and 993");
  });

  test("connects through the guard when private networks are allowed", async () => {
    const port = await listen(createServer(echo));
    const socket = await createPluginNet({
      pluginName: "Test",
      hosts: ["127.0.0.1"],
      limits: privateLimits,
      ports: [port],
    }).connect({ host: "127.0.0.1", port, tls: false });
    sockets.push(socket);
    await socket.write("ping");
    expect(await readText(socket)).toBe("ping");
  });
});

describe("plugin sockets", () => {
  test("reads, writes and returns null once the server closes", async () => {
    const port = await listen(createServer(echo));
    const socket = await open({ port });
    await socket.write(new TextEncoder().encode("hello"));
    expect(await readText(socket)).toBe("hello");
    await socket.write("bye");
    expect(await readText(socket)).toBe("closing");
    expect(await socket.read()).toBeNull();
    expect(await socket.read()).toBeNull();
    await expect(socket.write("more")).rejects.toThrow("is closed");
  });

  test("close is idempotent and ends pending reads", async () => {
    const port = await listen(createServer(echo));
    const socket = await open({ port });
    const pending = socket.read();
    socket.close();
    socket.close();
    expect(await pending).toBeNull();
    expect(await socket.read()).toBeNull();
  });

  test("abort rejects a pending read and later writes", async () => {
    const port = await listen(createServer(echo));
    const controller = new AbortController();
    const socket = await open({ port, signal: controller.signal });
    const pending = socket.read();
    controller.abort(new Error("Run stopped."));
    await expect(pending).rejects.toThrow("Run stopped.");
    await expect(socket.write("x")).rejects.toThrow("Run stopped.");
  });

  test("a read with no data rejects after the idle timeout", async () => {
    const port = await listen(createServer(echo));
    const socket = await open({ port, timeoutMs: 100 });
    await expect(socket.read()).rejects.toThrow("127.0.0.1 did not send anything for 1 second");
  });

  test("a write the server never accepts rejects after the timeout", async () => {
    const accepted: Socket[] = [];
    const port = await listen(
      createServer((socket) => {
        socket.pause();
        socket.on("error", () => {});
        accepted.push(socket);
      }),
    );
    const socket = await open({ port, timeoutMs: 200 });
    await expect(socket.write(new Uint8Array(64 * 1024 * 1024))).rejects.toThrow(
      "127.0.0.1 did not accept data for 1 second",
    );
    await expect(socket.write("more")).rejects.toThrow("did not accept data");
    for (const each of accepted) each.destroy();
  });

  test("fails to connect to a closed port", async () => {
    const port = await listen(createServer(echo));
    servers.pop()?.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await expect(open({ port })).rejects.toThrow(`Could not connect to 127.0.0.1:${port}`);
  });

  test("delivers every byte when the server sends more than the buffer holds", async () => {
    const total = 3 * 1024 * 1024;
    const port = await listen(createServer((socket) => socket.end(Buffer.alloc(total, 7))));
    const socket = await open({ port, maxBufferedBytes: 64 * 1024 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    let received = 0;
    for (let chunk = await socket.read(); chunk; chunk = await socket.read()) {
      received += chunk.byteLength;
    }
    expect(received).toBe(total);
  });

  test("connects over TLS and verifies the certificate", async () => {
    const port = await listen(createTlsServer({ key, cert }, echo));
    const socket = await open({ port, tls: true, ca: cert });
    await socket.write("secure");
    expect(await readText(socket)).toBe("secure");
    await expect(socket.startTls()).rejects.toThrow("already secure");
  });

  test("refuses a certificate it cannot verify", async () => {
    const port = await listen(createTlsServer({ key, cert }, echo));
    await expect(open({ port, tls: true })).rejects.toThrow(
      `Could not connect to 127.0.0.1:${port}`,
    );
  });

  test("upgrades a plain connection with startTls", async () => {
    const port = await listen(
      createServer((plain) => {
        plain.once("data", () => {
          plain.write("ready\r\n", () => {
            const secure = new TLSSocket(plain, { isServer: true, key, cert });
            echo(secure as unknown as Socket);
          });
        });
      }),
    );
    const socket = await open({ port, ca: cert });
    await socket.write("STARTTLS\r\n");
    expect(await readText(socket)).toBe("ready\r\n");
    await socket.startTls();
    await socket.write("inside");
    expect(await readText(socket)).toBe("inside");
    await expect(socket.startTls()).rejects.toThrow("already secure");
  });
});
