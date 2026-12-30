import { connect } from "node:net";
import type { Socket } from "node:net";

import type { JsonValue, PostgresDriver, PostgresResult } from "@repo/engine";
import postgres from "postgres";
import type { Options } from "postgres";

const connectTimeoutSeconds = 10;
const batchRows = 100;
const receiveCheckMs = 10;
const receiveSlackBytes = 1024 * 1024;
const textTypes = [1082, 1114, 1184];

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
  if (value instanceof Uint8Array) return `\\x${Buffer.from(value).toString("hex")}`;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonOf);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonOf(item)]));
}

function isJsonDocument(value: string) {
  if (!/^\s*[[{]/.test(value)) return false;
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

// Only used for parameters the server says are json or jsonb. JSON that is already text is sent as
// it is, because encoding it again would save one long string.
function serializeJson(value: unknown) {
  return typeof value === "string" && isJsonDocument(value) ? value : JSON.stringify(value);
}

function describe(error: unknown, host: string, port: number) {
  if (!(error instanceof Error)) return new Error(String(error));
  const code = "code" in error ? String(error.code) : "";
  if (code === "57014")
    return new Error("The query took too long and was stopped.", { cause: error });
  const detail = "detail" in error && error.detail ? ` ${String(error.detail)}` : "";
  const hint = "hint" in error && error.hint ? ` ${String(error.hint)}` : "";
  if (/^[0-9A-Z]{5}$/.test(code)) {
    return new Error(`PostgreSQL: ${error.message}.${detail}${hint}`, { cause: error });
  }
  return new Error(`Could not query the database at ${host}:${port}: ${error.message || code}`, {
    cause: error,
  });
}

function tooLarge(maxResultBytes: number) {
  return new Error(
    `The result is larger than ${Math.round(maxResultBytes / 1024 / 1024)} MB. Select fewer rows or columns.`,
  );
}

export const runPostgresQuery: PostgresDriver = async (input) => {
  if (input.signal?.aborted) throw input.signal.reason;
  let connection: Socket | null = null;
  const client = postgres({
    host: input.host,
    port: input.port,
    database: input.database,
    user: input.user,
    password: () => input.password,
    ssl: input.ssl === "disable" ? false : input.ssl,
    socket: (async () => {
      connection = await openSocket(input.address, input.port);
      return connection;
    }) as unknown as Options["socket"],
    max: 1,
    prepare: false,
    connect_timeout: connectTimeoutSeconds,
    connection: { application_name: "chainos" },
    onnotice: () => {},
    types: {
      json: {
        to: 114,
        from: [114, 3802],
        serialize: serializeJson,
        parse: (value: string) => JSON.parse(value) as unknown,
      },
      temporal: {
        to: 1184,
        from: textTypes,
        serialize: (value: unknown) => String(value),
        parse: (value: string) => value,
      },
    },
  });
  const deadline = AbortSignal.timeout(connectTimeoutSeconds * 1000 + input.timeoutMs + 5000);
  const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      reject(
        input.signal?.aborted
          ? input.signal.reason
          : new Error("The query took too long and was stopped."),
      );
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

  let oversized: Error | null = null;
  // The driver holds a whole row before handing it over, so the size is also watched on the wire.
  const receiveLimit = input.maxResultBytes * 2 + receiveSlackBytes;
  let watch: ReturnType<typeof setInterval> | undefined;
  const overflowed = new Promise<never>((_, reject) => {
    watch = setInterval(() => {
      const socket = connection as Socket | null;
      if (!socket || socket.bytesRead <= receiveLimit) return;
      clearInterval(watch);
      oversized = tooLarge(input.maxResultBytes);
      socket.destroy();
      reject(oversized);
    }, receiveCheckMs);
  });

  async function query(): Promise<PostgresResult> {
    return client.begin(async (transaction) => {
      await transaction.unsafe(`set local statement_timeout = ${Math.round(input.timeoutMs)}`);
      const rows: Record<string, JsonValue>[] = [];
      let seen: { name: string; type: number }[] = [];
      let size = 0;
      let truncated = false;
      const result = await transaction
        .unsafe(input.text, input.params as never[])
        .cursor(batchRows, (batch) => {
          seen = (batch as { columns?: typeof seen }).columns ?? seen;
          for (const source of batch) {
            if (rows.length >= input.maxRows) {
              truncated = true;
              return client.CLOSE;
            }
            const row = jsonOf(source) as Record<string, JsonValue>;
            size += JSON.stringify(row).length;
            if (size > input.maxResultBytes) {
              oversized = tooLarge(input.maxResultBytes);
              throw oversized;
            }
            rows.push(row);
          }
        });
      const columns = (result as { columns?: typeof seen }).columns ?? seen;
      const types = columns.length
        ? await transaction.unsafe<{ oid: number; typname: string }[]>(
            "select oid::int4 as oid, typname from pg_type where oid = any($1::oid[])",
            [columns.map((column) => column.type)],
          )
        : [];
      const typeNames = new Map(types.map((type) => [Number(type.oid), type.typname]));
      return {
        rows,
        rowCount: columns.length ? rows.length : (result.count ?? 0),
        fields: columns.map((column) => ({
          name: column.name,
          type: typeNames.get(column.type) ?? String(column.type),
        })),
        truncated,
      };
    });
  }

  try {
    return await Promise.race([query(), aborted, overflowed]);
  } catch (error) {
    if (input.signal?.aborted) throw input.signal.reason;
    throw oversized ?? describe(error, input.host, input.port);
  } finally {
    clearInterval(watch);
    signal.removeEventListener("abort", onAbort);
    await client.end({ timeout: 1 }).catch(() => undefined);
  }
};
