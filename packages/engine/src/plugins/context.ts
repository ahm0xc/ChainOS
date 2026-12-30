import { isIP } from "node:net";

import { sendHttpRequest } from "../http.ts";
import { resolveAllowedAddress } from "../network-guard.ts";
import { attachedFailureOf, httpFailureOf } from "../retry.ts";
import type { FailureObserver } from "../retry.ts";
import { openSocket } from "../socket.ts";
import type { EngineHost, EngineLimits } from "../types.ts";
import { corePluginId } from "./contract.ts";
import type {
  PluginContext,
  PluginFiles,
  PluginHttp,
  PluginHttpLimits,
  PluginHttpRequest,
  PluginMysql,
  PluginNet,
  PluginNetRules,
  PluginPostgres,
  PluginStorage,
} from "./contract.ts";
import {
  bytesOfFile,
  fileValueOf,
  isInlineFile,
  limitStream,
  megabytesOf,
  readAll,
  readChunks,
} from "./files.ts";
import type { FileStore, FileValue } from "./files.ts";

const defaultTimeoutMs = 30_000;
const maxTimeoutMs = 120_000;
const maxBufferedSocketBytes = 1024 * 1024;
const maxPort = 65_535;
export const maxPostgresRows = 1000;
export const maxMysqlRows = 1000;
const hostNamePattern = /^[a-z0-9_]([a-z0-9._-]*[a-z0-9_.])?$/i;

// Sockets default to mail ports (IMAP 143/993, SMTP submission 465/587) on the plugin's named hosts,
// to keep plugins from probing arbitrary services. Port 25 is left out: it is server-to-server relay.
// A plugin for a server the user chooses, such as Redis, declares its own net rules instead.
export const socketPorts: readonly number[] = [143, 465, 587, 993];

export function isHostAllowed(hostname: string, hosts: readonly string[]) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return hosts.some((pattern) => {
    const rule = pattern.toLowerCase();
    if (rule === "*") return true;
    if (rule.startsWith("*.")) return host.endsWith(rule.slice(1));
    return host === rule;
  });
}

// The URL parser drops dot segments even when they are percent-encoded, so an ID of ".." would
// point an authenticated request at a different endpoint.
function hasDotSegment(url: string) {
  const path = url
    .replace(/[\t\n\r]/g, "")
    .replace(/^[^:/?#]+:[\\/]*/, "")
    .split(/[?#]/, 1)[0]!;
  return path.split(/[\\/]/).some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment));
}

function tooLarge(name: string, maxBytes: number) {
  return `${name || "The file"} is larger than ${megabytesOf(maxBytes)} MB, which is the most a file can be here.`;
}

function singleStream(bytes: Uint8Array) {
  return new Response(new Uint8Array(bytes)).body!;
}

export function createPluginFiles(options: {
  store?: FileStore;
  limits: EngineLimits;
}): PluginFiles {
  const { store, limits } = options;

  function open(file: FileValue) {
    if (isInlineFile(file)) return Promise.resolve(singleStream(bytesOfFile(file)));
    if (!store) {
      throw new Error(
        `The content of ${file.name || "this file"} is not available, because this server keeps files in memory.`,
      );
    }
    return store.read(file);
  }

  return {
    async create(input) {
      if (input.bytes.byteLength > limits.maxFileBytes) {
        throw new Error(tooLarge(input.name, limits.maxFileBytes));
      }
      return store ? store.write({ ...input, content: input.bytes }) : fileValueOf(input);
    },
    async bytes(file, maxBytes) {
      if (file.size > maxBytes) throw new Error(tooLarge(file.name, maxBytes));
      return readAll(limitStream(await open(file), maxBytes, tooLarge(file.name, maxBytes)));
    },
    async *chunks(file, chunkBytes) {
      yield* readChunks(await open(file), chunkBytes);
    },
  };
}

export function createPluginHttp(options: {
  pluginName: string;
  hosts: readonly string[] | null;
  limits: EngineLimits;
  overrides?: PluginHttpLimits;
  signal?: AbortSignal;
  store?: FileStore;
  observe?: FailureObserver;
  singleTry?: boolean;
}): PluginHttp {
  const { hosts, pluginName } = options;
  const timeoutCapMs = options.overrides?.maxTimeoutMs ?? maxTimeoutMs;

  function allowHost(url: URL) {
    if (!hosts || isHostAllowed(url.hostname, hosts)) return;
    const allowed = hosts.length > 0 ? hosts.join(", ") : "no hosts";
    throw new Error(
      `The request to ${url.hostname} was blocked because ${pluginName} may only call ${allowed}.`,
    );
  }

  async function send(input: PluginHttpRequest, responseType: "text" | "bytes" | "stream") {
    if (hosts && hasDotSegment(input.url)) {
      throw new Error(
        `The request was not sent because an ID or name in its address is only dots, which ${pluginName} does not use.`,
      );
    }
    let target: URL;
    try {
      target = new URL(input.url);
    } catch {
      throw new Error(`${input.url} is not a valid URL. Include https:// at the start.`);
    }
    for (const [key, value] of Object.entries(input.query ?? {})) {
      target.searchParams.append(key, value);
    }
    const origin = target.origin;
    const allow = input.sameOrigin
      ? (url: URL) => {
          if (url.origin !== origin) {
            throw new Error(
              `The request to ${target.host} was redirected to ${url.host}, which ${pluginName} does not follow.`,
            );
          }
          allowHost(url);
        }
      : allowHost;
    allow(target);
    const headers = { ...input.headers };
    let body: string | Uint8Array | null = input.bodyBytes ?? input.body ?? null;
    if (input.json !== undefined) {
      body = JSON.stringify(input.json);
      if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
        headers["Content-Type"] = "application/json";
      }
    }
    if (body !== null && Buffer.byteLength(body) > options.limits.maxHttpRequestBytes) {
      throw new Error(
        `The request body is larger than ${Math.round(options.limits.maxHttpRequestBytes / 1024 / 1024)} MB and was not sent.`,
      );
    }
    const method = input.method ?? "GET";
    try {
      const response = await sendHttpRequest({
        method,
        url: target.toString(),
        headers,
        body,
        responseType,
        timeoutMs: Math.min(input.timeoutMs ?? defaultTimeoutMs, timeoutCapMs),
        retries: options.singleTry ? 0 : (input.retries ?? 0),
        failOnErrorStatus: input.failOnErrorStatus ?? true,
        maxResponseBytes: options.limits.maxHttpResponseBytes,
        allowPrivateNetwork: options.limits.allowPrivateNetwork,
        allowHost: allow,
        signal: options.signal,
      });
      options.observe?.({
        method,
        failure: response.status >= 400 ? httpFailureOf(response.status, response.headers) : null,
      });
      return response;
    } catch (error) {
      const failure = attachedFailureOf(error);
      if (failure) options.observe?.({ method, failure });
      throw error;
    }
  }

  return {
    async request(input) {
      const { status, headers, body } = await send(input, "text");
      return { status, headers, body };
    },
    download: (input) => send(input, "bytes"),
    async downloadFile(input, described) {
      const { status, headers, body, stream } = await send(input, "stream");
      if (!stream) return { status, headers, body, file: null };
      const maxBytes = options.limits.maxFileBytes;
      const message = tooLarge(described.name, maxBytes);
      if (Number(headers["content-length"] ?? 0) > maxBytes) {
        await stream.cancel().catch(() => undefined);
        throw new Error(message);
      }
      const name = described.name;
      const mimeType =
        described.mimeType ||
        headers["content-type"]?.split(";")[0]?.trim() ||
        "application/octet-stream";
      const content = limitStream(stream, maxBytes, message);
      const file = options.store
        ? await options.store.write({ name, mimeType, content })
        : fileValueOf({ name, mimeType, bytes: await readAll(content) });
      return { status, headers, body, file };
    },
  };
}

function listOf(items: readonly (string | number)[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export function createPluginNet(options: {
  pluginName: string;
  hosts: readonly string[] | null;
  limits: EngineLimits;
  overrides?: PluginHttpLimits;
  signal?: AbortSignal;
  ports?: readonly number[];
  net?: PluginNetRules;
}): PluginNet {
  const { hosts, pluginName } = options;
  const ports = options.ports ?? socketPorts;
  const { anyHost = false, minPort } = options.net ?? {};
  const isPortAllowed = (port: number) =>
    minPort === undefined ? ports.includes(port) : port >= minPort && port <= maxPort;
  const allowedPorts = minPort === undefined ? listOf(ports) : `${minPort} to ${maxPort}`;
  const timeoutCapMs = options.overrides?.maxTimeoutMs ?? maxTimeoutMs;

  return {
    connect(input) {
      const host = input.host.trim();
      if (!host) return Promise.reject(new Error("Enter a server name to connect to."));
      const named = (hosts ?? []).filter((pattern) => pattern !== "*");
      if (!anyHost && !isHostAllowed(host, named)) {
        const allowed = named.length > 0 ? listOf(named) : "no servers";
        return Promise.reject(
          new Error(
            `The connection to ${host} was blocked because ${pluginName} may only connect to ${allowed}.`,
          ),
        );
      }
      if (!Number.isInteger(input.port) || !isPortAllowed(input.port)) {
        return Promise.reject(
          new Error(
            `The connection to ${host} on port ${input.port} was blocked because ${minPort === undefined ? "plugins" : pluginName} may only connect on ports ${allowedPorts}.`,
          ),
        );
      }
      return openSocket({
        host,
        port: input.port,
        tls: input.tls,
        timeoutMs: Math.min(input.timeoutMs ?? defaultTimeoutMs, timeoutCapMs),
        maxBufferedBytes: maxBufferedSocketBytes,
        allowPrivateNetwork: options.limits.allowPrivateNetwork,
        signal: options.signal,
      });
    },
  };
}

export function createPluginPostgres(options: {
  pluginName: string;
  hosts: readonly string[] | null;
  limits: EngineLimits;
  driver?: EngineHost["postgres"];
  signal?: AbortSignal;
}): PluginPostgres {
  const { hosts, pluginName, driver } = options;

  return {
    async query(input) {
      if (!driver) throw new Error("This server cannot connect to PostgreSQL.");
      const host = input.connection.host
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, "")
        .replace(/\.$/, "");
      if (!isIP(host) && !hostNamePattern.test(host)) {
        throw new Error("Enter the database host as a single host name or IP address.");
      }
      if (hosts && !isHostAllowed(host, hosts)) {
        throw new Error(
          `The connection to ${host} was blocked because ${pluginName} may not connect to it.`,
        );
      }
      const { port } = input.connection;
      if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new Error("The database port must be a number from 1 to 65535.");
      }
      if (options.signal?.aborted) throw options.signal.reason;
      const { address } = await resolveAllowedAddress(host, options.limits.allowPrivateNetwork);
      return driver({
        ...input.connection,
        host,
        address,
        text: input.text,
        params: input.params ?? [],
        maxRows: Math.max(1, Math.min(input.maxRows ?? maxPostgresRows, maxPostgresRows)),
        maxResultBytes: options.limits.maxHttpResponseBytes,
        timeoutMs: Math.max(1, Math.min(input.timeoutMs ?? defaultTimeoutMs, maxTimeoutMs)),
        signal: options.signal,
      });
    },
  };
}

export function createPluginMysql(options: {
  pluginName: string;
  hosts: readonly string[] | null;
  limits: EngineLimits;
  driver?: EngineHost["mysql"];
  signal?: AbortSignal;
}): PluginMysql {
  const { hosts, pluginName, driver } = options;

  return {
    async query(input) {
      if (!driver) throw new Error("This server cannot connect to MySQL.");
      const host = input.connection.host
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, "")
        .replace(/\.$/, "");
      if (!isIP(host) && !hostNamePattern.test(host)) {
        throw new Error("Enter the database host as a single host name or IP address.");
      }
      if (hosts && !isHostAllowed(host, hosts)) {
        throw new Error(
          `The connection to ${host} was blocked because ${pluginName} may not connect to it.`,
        );
      }
      const { port } = input.connection;
      if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new Error("The database port must be a number from 1 to 65535.");
      }
      if (options.signal?.aborted) throw options.signal.reason;
      const { address } = await resolveAllowedAddress(host, options.limits.allowPrivateNetwork);
      return driver({
        ...input.connection,
        host,
        address,
        text: input.text,
        params: input.params ?? [],
        maxRows: Math.max(1, Math.min(input.maxRows ?? maxMysqlRows, maxMysqlRows)),
        maxResultBytes: options.limits.maxHttpResponseBytes,
        timeoutMs: Math.max(1, Math.min(input.timeoutMs ?? defaultTimeoutMs, maxTimeoutMs)),
        signal: options.signal,
      });
    },
  };
}

export function prefixStorage(storage: PluginStorage, prefix: string | null): PluginStorage {
  if (prefix === null) return storage;
  const scoped = (key: string) => `${prefix}:${key}`;
  return {
    get: (key) => storage.get(scoped(key)),
    set: (key, value) => storage.set(scoped(key), value),
    delete: (key) => storage.delete(scoped(key)),
    increment: (key, by) => storage.increment(scoped(key), by),
  };
}

export function createPluginContext(options: {
  plugin: {
    id: string;
    name: string;
    hosts: readonly string[];
    http?: PluginHttpLimits;
    net?: PluginNetRules;
  };
  host: Pick<EngineHost, "storage" | "files" | "postgres" | "mysql">;
  limits: EngineLimits;
  signal?: AbortSignal;
  observe?: FailureObserver;
  singleTry?: boolean;
}): PluginContext {
  const isCore = options.plugin.id === corePluginId;
  const hosts = isCore ? null : options.plugin.hosts;
  return {
    http: createPluginHttp({
      pluginName: options.plugin.name,
      hosts,
      limits: options.limits,
      overrides: options.plugin.http,
      signal: options.signal,
      store: options.host.files,
      observe: options.observe,
      singleTry: options.singleTry,
    }),
    net: createPluginNet({
      pluginName: options.plugin.name,
      hosts,
      limits: options.limits,
      overrides: options.plugin.http,
      signal: options.signal,
      net: options.plugin.net,
    }),
    postgres: createPluginPostgres({
      pluginName: options.plugin.name,
      hosts,
      limits: options.limits,
      driver: options.host.postgres,
      signal: options.signal,
    }),
    mysql: createPluginMysql({
      pluginName: options.plugin.name,
      hosts,
      limits: options.limits,
      driver: options.host.mysql,
      signal: options.signal,
    }),
    files: createPluginFiles({ store: options.host.files, limits: options.limits }),
    storage: prefixStorage(options.host.storage, isCore ? null : options.plugin.id),
    limits: options.limits,
    signal: options.signal,
  };
}
