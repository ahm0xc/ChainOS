import { expect, test } from "bun:test";
import { createServer } from "node:net";

import { runPostgresQuery } from "./postgres";

const signedIn = Buffer.from([82, 0, 0, 0, 8, 0, 0, 0, 0]);
const ready = Buffer.from([90, 0, 0, 0, 5, 73]);

test("a row far larger than the limit is refused while it is still arriving", async () => {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(Buffer.concat([signedIn, ready]));
      socket.once("data", () => {
        const header = Buffer.alloc(5);
        header.write("D");
        header.writeUInt32BE(64 * 1024 * 1024, 1);
        socket.write(header);
        socket.write(Buffer.alloc(8 * 1024 * 1024));
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };

  await expect(
    runPostgresQuery({
      host: "database.test",
      address: "127.0.0.1",
      port,
      database: "test",
      user: "test",
      password: "test",
      ssl: "disable",
      text: "select 1",
      params: [],
      maxRows: 10,
      maxResultBytes: 1024 * 1024,
      timeoutMs: 10_000,
    }),
  ).rejects.toThrow("larger than 1 MB");
  server.close();
});

function message(type: string, body: Buffer = Buffer.alloc(0)) {
  const header = Buffer.alloc(5);
  header.write(type);
  header.writeUInt32BE(body.length + 4, 1);
  return Buffer.concat([header, body]);
}

function boundValuesOf(bind: Buffer) {
  let at = bind.indexOf(0, bind.indexOf(0) + 1) + 1;
  at += 2 + bind.readUInt16BE(at) * 2;
  const total = bind.readUInt16BE(at);
  at += 2;
  return Array.from({ length: total }, () => {
    const length = bind.readInt32BE(at);
    at += 4;
    if (length < 0) return null;
    const value = bind.toString("utf8", at, at + length);
    at += length;
    return value;
  });
}

async function boundForJsonb(params: string[]) {
  const described = Buffer.alloc(2 + params.length * 4);
  described.writeUInt16BE(params.length, 0);
  params.forEach((_, index) => described.writeUInt32BE(3802, 2 + index * 4));
  let bound: (string | null)[] = [];
  const server = createServer((socket) => {
    let pending = Buffer.alloc(0);
    let greeted = false;
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      pending = Buffer.concat([pending, chunk]);
      if (!greeted) {
        greeted = true;
        pending = Buffer.alloc(0);
        socket.write(Buffer.concat([signedIn, ready]));
        return;
      }
      while (pending.length >= 5 && pending.length >= 1 + pending.readUInt32BE(1)) {
        const type = String.fromCharCode(pending[0]!);
        const body = pending.subarray(5, 1 + pending.readUInt32BE(1));
        pending = pending.subarray(1 + pending.readUInt32BE(1));
        if (type === "Q") {
          socket.write(Buffer.concat([message("C", Buffer.from("SET\0")), ready]));
        }
        if (type === "P") socket.write(message("1"));
        if (type === "D") socket.write(Buffer.concat([message("t", described), message("n")]));
        if (type === "B") {
          bound = boundValuesOf(body);
          socket.destroy();
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await runPostgresQuery({
    host: "database.test",
    address: "127.0.0.1",
    port,
    database: "test",
    user: "test",
    password: "test",
    ssl: "disable",
    text: "insert into t values ($1)",
    params,
    maxRows: 10,
    maxResultBytes: 1024 * 1024,
    timeoutMs: 2000,
  }).catch(() => undefined);
  server.close();
  return bound;
}

test("JSON typed as text is bound to a jsonb parameter without being encoded again", async () => {
  expect(await boundForJsonb(['{"a":1}', " [1]", "plain", "42", "{not json"])).toEqual([
    '{"a":1}',
    " [1]",
    '"plain"',
    '"42"',
    '"{not json"',
  ]);
});
