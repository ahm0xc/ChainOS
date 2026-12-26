import { afterEach, expect, test } from "bun:test";

import type { MysqlDriverInput } from "@repo/engine";
import { createServer } from "mysql2";

import { runMysqlQuery } from "./mysql";

type Column = { name: string; columnType: number; characterSet: number };

type ServerConnection = {
  threadId: number;
  sequenceId: number;
  _resetSequenceId: () => void;
  on: (event: string, listener: (...args: never[]) => void) => void;
  serverHandshake: (options: Record<string, unknown>) => void;
  write: (buffer: Buffer) => void;
  writeColumns: (columns: Record<string, unknown>[]) => void;
  writeTextRow: (row: unknown[]) => void;
  writeEof: () => void;
  writeOk: (result?: { affectedRows?: number; insertId?: number }) => void;
  writeError: (error: { code: number; message: string }) => void;
};

type Handlers = {
  query?: (sql: string, connection: ServerConnection) => void;
  prepare?: (sql: string, connection: ServerConnection) => void;
  execute?: (values: unknown[], connection: ServerConnection) => void;
};

const tlsFlag = 0x800;
const utf8 = 45;
const binary = 63;
const int = 3;
const varchar = 253;
const blob = 252;

type TestServer = {
  listen: (port: number, host: string, ready: () => void) => void;
  close: (done: () => void) => void;
  _server: { address: () => { port: number } };
};

const servers: TestServer[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close(() => {});
});

async function serve(handlers: Handlers, capabilityFlags = 0xffffff ^ tlsFlag) {
  let nextId = 1;
  const server = createServer((socket) => {
    const connection = socket as unknown as ServerConnection;
    connection.on("error", () => {});
    connection.threadId = nextId++;
    connection.serverHandshake({
      protocolVersion: 10,
      serverVersion: "8.4.0-test",
      connectionId: connection.threadId,
      statusFlags: 2,
      characterSet: utf8,
      capabilityFlags,
      authCallback: (_client: unknown, accept: () => void) => {
        accept();
        connection._resetSequenceId();
      },
    });
    function answer(respond: () => void) {
      connection.sequenceId = 1;
      respond();
      connection._resetSequenceId();
    }
    connection.on("query", ((sql: string) =>
      answer(() => handlers.query?.(sql, connection))) as never);
    connection.on("stmt_prepare", ((sql: string) =>
      answer(() => handlers.prepare?.(sql, connection))) as never);
    connection.on("stmt_execute", ((
      _id: number,
      _flags: number,
      _iterations: number,
      values: unknown[],
    ) => answer(() => handlers.execute?.(values, connection))) as never);
  }) as unknown as TestServer;
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server._server.address();
  return port;
}

function inputOf(port: number, input: Partial<MysqlDriverInput> = {}): MysqlDriverInput {
  return {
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
    ...input,
  };
}

function columnOf({ name, columnType, characterSet }: Column) {
  return {
    catalog: "def",
    schema: "test",
    table: "users",
    orgTable: "users",
    name,
    orgName: name,
    characterSet,
    columnLength: 255,
    columnType,
    flags: 0,
    decimals: 0,
  };
}

function sendRows(connection: ServerConnection, columns: Column[], rows: unknown[][]) {
  connection.writeColumns(columns.map(columnOf));
  for (const row of rows) connection.writeTextRow(row);
  connection.writeEof();
}

function packet(sequence: number, body: Buffer) {
  const header = Buffer.alloc(4);
  header.writeUIntLE(body.length, 0, 3);
  header.writeUInt8(sequence, 3);
  return Buffer.concat([header, body]);
}

function prepared(parameters: number) {
  const head = Buffer.alloc(12);
  head.writeUInt32LE(1, 1);
  head.writeUInt16LE(parameters, 7);
  const definition = Buffer.concat([
    Buffer.from([3, 100, 101, 102, 0, 0, 0, 1, 63, 0, 0x0c]),
    Buffer.from([binary, 0, 0, 0, 0, 0, varchar, 0, 0, 0, 0, 0]),
  ]);
  const end = Buffer.from([0xfe, 0, 0, 2, 0]);
  const packets = [packet(1, head)];
  for (let index = 0; index < parameters; index++) packets.push(packet(index + 2, definition));
  if (parameters > 0) packets.push(packet(parameters + 2, end));
  return Buffer.concat(packets);
}

test("rows come back keyed by column, with type names and binary as hex", async () => {
  const port = await serve({
    query: (_sql, connection) =>
      sendRows(
        connection,
        [
          { name: "id", columnType: int, characterSet: binary },
          { name: "email", columnType: varchar, characterSet: utf8 },
          { name: "avatar", columnType: blob, characterSet: binary },
          { name: "bio", columnType: blob, characterSet: utf8 },
        ],
        [
          [1, "ada@example.com", "\u0001\u007f", "Hello"],
          [2, "bob@example.com", null, null],
        ],
      ),
  });
  expect(await runMysqlQuery(inputOf(port))).toEqual({
    rows: [
      { id: 1, email: "ada@example.com", avatar: "0x017f", bio: "Hello" },
      { id: 2, email: "bob@example.com", avatar: null, bio: null },
    ],
    rowCount: 2,
    fields: [
      { name: "id", type: "int" },
      { name: "email", type: "varchar" },
      { name: "avatar", type: "blob" },
      { name: "bio", type: "text" },
    ],
    truncated: false,
    insertId: null,
  });
});

test("rows past the limit are dropped and the result says so", async () => {
  const port = await serve({
    query: (_sql, connection) =>
      sendRows(
        connection,
        [{ name: "id", columnType: int, characterSet: binary }],
        Array.from({ length: 50 }, (_, index) => [index]),
      ),
  });
  const result = await runMysqlQuery(inputOf(port, { maxRows: 3 }));
  expect(result.rows).toEqual([{ id: 0 }, { id: 1 }, { id: 2 }]);
  expect(result.truncated).toBe(true);
});

test("a write reports the rows it changed and the insert id", async () => {
  const port = await serve({
    query: (_sql, connection) => connection.writeOk({ affectedRows: 2, insertId: 41 }),
  });
  expect(await runMysqlQuery(inputOf(port, { text: "insert into t () values ()" }))).toEqual({
    rows: [],
    rowCount: 2,
    fields: [],
    truncated: false,
    insertId: 41,
  });
});

test("parameters are bound by the server and never written into the SQL", async () => {
  const seen: { sql: string[]; values: unknown[] } = { sql: [], values: [] };
  const port = await serve({
    query: (sql, connection) => {
      seen.sql.push(sql);
      connection.writeOk();
    },
    prepare: (sql, connection) => {
      seen.sql.push(sql);
      connection.write(prepared(3));
    },
    execute: (values, connection) => {
      seen.values = values;
      connection.writeOk({ affectedRows: 1, insertId: 7 });
    },
  });
  const result = await runMysqlQuery(
    inputOf(port, {
      text: "insert into users (email, tags, meta) values (?, ?, ?)",
      params: ["x' or '1'='1", ["a", "b"], { plan: "pro" }],
    }),
  );
  expect(result).toMatchObject({ rowCount: 1, insertId: 7 });
  expect(seen.sql).toEqual(["insert into users (email, tags, meta) values (?, ?, ?)"]);
  expect(seen.values.map(String)).toEqual(["x' or '1'='1", '["a","b"]', '{"plan":"pro"}']);
});

test("a server error is passed on in plain words", async () => {
  const port = await serve({
    query: (_sql, connection) =>
      connection.writeError({ code: 1146, message: "Table 'test.nope' doesn't exist" }),
  });
  await expect(runMysqlQuery(inputOf(port))).rejects.toThrow(
    "MySQL: Table 'test.nope' doesn't exist.",
  );
});

test("a server without TLS is refused unless SSL is off or preferred", async () => {
  const port = await serve({
    query: (_sql, connection) => connection.writeOk({ affectedRows: 1 }),
  });
  await expect(runMysqlQuery(inputOf(port, { ssl: "require" }))).rejects.toThrow(
    "does not accept encrypted connections",
  );
  await expect(runMysqlQuery(inputOf(port, { ssl: "verify-full" }))).rejects.toThrow(
    "does not accept encrypted connections",
  );
  expect((await runMysqlQuery(inputOf(port, { ssl: "prefer" }))).rowCount).toBe(1);
});

test("a statement that runs too long is stopped on the server", async () => {
  const seen: string[] = [];
  const port = await serve({
    query: (sql, connection) => {
      seen.push(`${connection.threadId}: ${sql}`);
      if (sql.startsWith("kill")) connection.writeOk();
    },
  });
  await expect(
    runMysqlQuery(inputOf(port, { text: "update t set a = 1", timeoutMs: 100 })),
  ).rejects.toThrow("took too long");
  expect(seen).toEqual(["1: update t set a = 1", "2: kill query 1"]);
});

test("a cancelled run stops its statement", async () => {
  const seen: string[] = [];
  const controller = new AbortController();
  const port = await serve({
    query: (sql, connection) => {
      seen.push(sql);
      if (sql.startsWith("kill")) connection.writeOk();
      else controller.abort(new Error("The run was cancelled."));
    },
  });
  await expect(runMysqlQuery(inputOf(port, { signal: controller.signal }))).rejects.toThrow(
    "The run was cancelled.",
  );
  expect(seen).toEqual(["select 1", "kill query 1"]);
});

test("a result larger than the limit is refused", async () => {
  const port = await serve({
    query: (_sql, connection) =>
      sendRows(
        connection,
        [{ name: "body", columnType: blob, characterSet: utf8 }],
        Array.from({ length: 8 }, () => ["x".repeat(400 * 1024)]),
      ),
  });
  await expect(runMysqlQuery(inputOf(port))).rejects.toThrow("larger than 1 MB");
});

test("a database that is not there says where it looked", async () => {
  const port = await serve({});
  for (const server of servers.splice(0)) server.close(() => {});
  await expect(runMysqlQuery(inputOf(port))).rejects.toThrow(
    `Could not query the database at database.test:${port}`,
  );
});
