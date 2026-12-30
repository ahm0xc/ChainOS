import { connect } from "node:net";
import type { Socket } from "node:net";

import type { JsonValue, MysqlDriver, MysqlDriverInput, MysqlResult } from "@repo/engine";
import { createConnection } from "mysql2";
import type { Connection, FieldPacket } from "mysql2";

const connectTimeoutSeconds = 10;
const receiveCheckMs = 10;
const receiveSlackBytes = 1024 * 1024;
const stopTimeoutMs = 3000;
const closeTimeoutMs = 1000;
const binaryCharset = 63;

const typeNames: Record<number, string> = {
  0: "decimal",
  1: "tinyint",
  2: "smallint",
  3: "int",
  4: "float",
  5: "double",
  6: "null",
  7: "timestamp",
  8: "bigint",
  9: "mediumint",
  10: "date",
  11: "time",
  12: "datetime",
  13: "year",
  16: "bit",
  242: "vector",
  245: "json",
  246: "decimal",
  247: "enum",
  248: "set",
  255: "geometry",
};

const textTypeNames: Record<number, [text: string, binary: string]> = {
  15: ["varchar", "varbinary"],
  249: ["tinytext", "tinyblob"],
  250: ["mediumtext", "mediumblob"],
  251: ["longtext", "longblob"],
  252: ["text", "blob"],
  253: ["varchar", "varbinary"],
  254: ["char", "binary"],
};

type Opened = { connection: Connection; socket: Socket };

type Header = { affectedRows?: number; insertId?: number | string };

function openSocket(address: string, port: number) {
  return new Promise<Socket>((resolve, reject) => {
    const socket = connect({ host: address, port });
    const timer = setTimeout(
      () => socket.destroy(new Error("The database did not answer in time.")),
      connectTimeoutSeconds * 1000,
    );
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
  });
}

function jsonOf(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "bigint") return String(value);
  if (value instanceof Uint8Array) return `0x${Buffer.from(value).toString("hex")}`;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonOf);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonOf(item)]));
}

// A list or object is sent as JSON text, which MySQL and MariaDB both store in a JSON column as
// that list or object.
function paramOf(value: JsonValue) {
  return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
}

function typeOf(field: FieldPacket) {
  const type = field.columnType ?? field.type ?? -1;
  const names = textTypeNames[type];
  if (names) return names[field.characterSet === binaryCharset ? 1 : 0];
  return typeNames[type] ?? String(type);
}

function codeOf(error: unknown) {
  return error instanceof Error && "code" in error ? String(error.code) : "";
}

function describe(error: unknown, host: string, port: number) {
  if (!(error instanceof Error)) return new Error(String(error));
  const code = codeOf(error);
  if (code === "ER_QUERY_INTERRUPTED")
    return new Error("The query took too long and was stopped.", { cause: error });
  if (code === "HANDSHAKE_NO_SSL_SUPPORT") {
    return new Error(
      `The database at ${host}:${port} does not accept encrypted connections. Turn TLS on there, or set SSL mode to Disable.`,
    );
  }
  const sent = "sqlMessage" in error && error.sqlMessage ? String(error.sqlMessage) : "";
  if (code === "ER_WRONG_ARGUMENTS") {
    return new Error(`MySQL: ${sent}. Pass one parameter for each ? in the SQL.`, { cause: error });
  }
  if (sent) return new Error(`MySQL: ${sent}.`, { cause: error });
  return new Error(`Could not query the database at ${host}:${port}: ${error.message || code}`, {
    cause: error,
  });
}

function tooLarge(maxResultBytes: number) {
  return new Error(
    `The result is larger than ${Math.round(maxResultBytes / 1024 / 1024)} MB. Select fewer rows or columns.`,
  );
}

async function connectWith(input: MysqlDriverInput, encrypted: boolean): Promise<Opened> {
  const socket = await openSocket(input.address, input.port);
  const verified = input.ssl === "verify-full";
  const connection = createConnection({
    host: input.host,
    port: input.port,
    database: input.database || undefined,
    user: input.user,
    password: input.password,
    stream: socket,
    ssl: encrypted ? { rejectUnauthorized: verified, verifyIdentity: verified } : undefined,
    allowPublicKeyRetrieval: !encrypted,
    connectTimeout: connectTimeoutSeconds * 1000,
    charset: "utf8mb4",
    dateStrings: true,
    supportBigNumbers: true,
    multipleStatements: false,
    flags: ["-LOCAL_FILES"],
    connectAttributes: { program_name: "chainos" },
  });
  connection.on("error", () => {});
  return new Promise((resolve, reject) => {
    connection.connect((error) => {
      if (!error) return resolve({ connection, socket });
      connection.destroy();
      reject(error);
    });
  });
}

async function open(input: MysqlDriverInput) {
  if (input.ssl !== "prefer") return connectWith(input, input.ssl !== "disable");
  try {
    return await connectWith(input, true);
  } catch (error) {
    if (codeOf(error) !== "HANDSHAKE_NO_SSL_SUPPORT") throw error;
    return connectWith(input, false);
  }
}

function within<T>(work: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function close(connection: Connection) {
  await within(new Promise<void>((resolve) => connection.end(() => resolve())), closeTimeoutMs);
  connection.destroy();
}

// Closing the connection does not stop a statement the server is already running, so a second
// connection tells the server to stop it. A stopped write is rolled back.
async function stopStatement(input: MysqlDriverInput, threadId: number) {
  if (!Number.isInteger(threadId)) return;
  let killer: Connection | null = null;
  async function kill() {
    killer = (await open(input)).connection;
    const target = killer;
    await new Promise<void>((resolve) => target.query(`kill query ${threadId}`, () => resolve()));
  }
  await within(
    kill().catch(() => undefined),
    stopTimeoutMs,
  );
  (killer as Connection | null)?.destroy();
}

function send(connection: Connection, input: MysqlDriverInput) {
  return new Promise<MysqlResult & { complete: boolean }>((resolve, reject) => {
    const rows: Record<string, JsonValue>[] = [];
    let fields: FieldPacket[] = [];
    let header: Header | null = null;
    let size = 0;
    let settled = false;

    function finish(truncated: boolean) {
      if (settled) return;
      settled = true;
      const insertId = header?.insertId;
      resolve({
        rows,
        rowCount: fields.length ? rows.length : (header?.affectedRows ?? 0),
        fields: fields.map((field) => ({ name: field.name, type: typeOf(field) })),
        truncated,
        insertId: insertId ? (jsonOf(insertId) as number | string) : null,
        complete: !truncated,
      });
    }

    function fail(error: unknown) {
      if (settled) return;
      settled = true;
      reject(error);
    }

    const options = { sql: input.text, rowsAsArray: true };
    const command =
      input.params.length > 0
        ? connection.execute({ ...options, values: input.params.map(paramOf) })
        : connection.query(options);
    command.on("error", fail);
    command.on("fields", (found: FieldPacket[] | undefined) => {
      if (found && fields.length === 0) fields = found;
    });
    command.on("result", (item: unknown, index?: number) => {
      if (settled) return;
      if (!Array.isArray(item)) {
        header = item as Header;
        return;
      }
      if (index) return;
      if (rows.length >= input.maxRows) return finish(true);
      const row = Object.fromEntries(
        item.map((value, position) => [fields[position]?.name ?? String(position), jsonOf(value)]),
      );
      size += JSON.stringify(row).length;
      if (size > input.maxResultBytes) return fail(tooLarge(input.maxResultBytes));
      rows.push(row);
    });
    command.on("end", () => finish(false));
  });
}

export const runMysqlQuery: MysqlDriver = async (input) => {
  if (input.signal?.aborted) throw input.signal.reason;
  let opened: Opened | null = null;
  let running = false;
  let complete = false;
  let stopped: unknown = null;
  let stop: (error: unknown) => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    stop = (error) => {
      stopped ??= error;
      reject(error);
    };
  });
  interrupted.catch(() => undefined);
  const onAbort = () => stop(input.signal?.reason);
  input.signal?.addEventListener("abort", onAbort, { once: true });
  const connectTimer = setTimeout(
    () => stop(new Error("The database did not answer in time.")),
    connectTimeoutSeconds * 2000,
  );
  let queryTimer: ReturnType<typeof setTimeout> | undefined;
  // The driver holds a whole row before handing it over, so the size is also watched on the wire.
  const receiveLimit = input.maxResultBytes * 2 + receiveSlackBytes;
  const watch = setInterval(() => {
    if (!opened || opened.socket.bytesRead <= receiveLimit) return;
    clearInterval(watch);
    opened.socket.destroy();
    stop(tooLarge(input.maxResultBytes));
  }, receiveCheckMs);

  async function query(): Promise<MysqlResult> {
    const active = await open(input);
    clearTimeout(connectTimer);
    if (stopped) {
      active.connection.destroy();
      throw stopped;
    }
    opened = active;
    queryTimer = setTimeout(
      () => stop(new Error("The query took too long and was stopped.")),
      input.timeoutMs,
    );
    running = true;
    const { complete: whole, ...result } = await send(active.connection, input);
    running = false;
    complete = whole;
    return result;
  }

  try {
    return await Promise.race([query(), interrupted]);
  } catch (error) {
    const active = opened as Opened | null;
    if (running && stopped && active) await stopStatement(input, active.connection.threadId);
    if (input.signal?.aborted) throw input.signal.reason;
    throw stopped ?? describe(error, input.host, input.port);
  } finally {
    clearInterval(watch);
    clearTimeout(connectTimer);
    clearTimeout(queryTimer);
    input.signal?.removeEventListener("abort", onAbort);
    const active = opened as Opened | null;
    if (active && complete) await close(active.connection);
    else active?.connection.destroy();
  }
};
