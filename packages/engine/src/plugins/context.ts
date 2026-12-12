import { sendHttpRequest } from "../http.ts";
import type { EngineHost, EngineLimits } from "../types.ts";
import { corePluginId } from "./contract.ts";
import type {
  PluginContext,
  PluginHttp,
  PluginHttpLimits,
  PluginHttpRequest,
  PluginStorage,
} from "./contract.ts";

const defaultTimeoutMs = 30_000;
const maxTimeoutMs = 120_000;

export function isHostAllowed(hostname: string, hosts: readonly string[]) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return hosts.some((pattern) => {
    const rule = pattern.toLowerCase();
    if (rule.startsWith("*.")) return host.endsWith(rule.slice(1));
    return host === rule;
  });
}

export function createPluginHttp(options: {
  pluginName: string;
  hosts: readonly string[] | null;
  limits: EngineLimits;
  overrides?: PluginHttpLimits;
  signal?: AbortSignal;
}): PluginHttp {
  const { hosts, pluginName } = options;
  const timeoutCapMs = options.overrides?.maxTimeoutMs ?? maxTimeoutMs;
  const responseCapBytes = Math.max(
    options.limits.maxHttpResponseBytes,
    options.overrides?.maxResponseBytes ?? 0,
  );

  function allowHost(url: URL) {
    if (!hosts || isHostAllowed(url.hostname, hosts)) return;
    const allowed = hosts.length > 0 ? hosts.join(", ") : "no hosts";
    throw new Error(
      `The request to ${url.hostname} was blocked because ${pluginName} may only call ${allowed}.`,
    );
  }

  async function send(input: PluginHttpRequest, responseType: "text" | "bytes") {
    let target: URL;
    try {
      target = new URL(input.url);
    } catch {
      throw new Error(`${input.url} is not a valid URL. Include https:// at the start.`);
    }
    for (const [key, value] of Object.entries(input.query ?? {})) {
      target.searchParams.append(key, value);
    }
    allowHost(target);
    const headers = { ...input.headers };
    let body: string | Uint8Array | null = input.bodyBytes ?? input.body ?? null;
    if (input.json !== undefined) {
      body = JSON.stringify(input.json);
      if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) {
        headers["Content-Type"] = "application/json";
      }
    }
    if (
      typeof body !== "string" &&
      body !== null &&
      body.byteLength > options.limits.maxHttpRequestBytes
    ) {
      throw new Error(
        `The request body is larger than ${Math.round(options.limits.maxHttpRequestBytes / 1024 / 1024)} MB and was not sent.`,
      );
    }
    return sendHttpRequest({
      method: input.method ?? "GET",
      url: target.toString(),
      headers,
      body,
      responseType,
      timeoutMs: Math.min(input.timeoutMs ?? defaultTimeoutMs, timeoutCapMs),
      retries: input.retries ?? 0,
      failOnErrorStatus: input.failOnErrorStatus ?? true,
      maxResponseBytes: responseCapBytes,
      allowPrivateNetwork: options.limits.allowPrivateNetwork,
      allowHost,
      signal: options.signal,
    });
  }

  return {
    async request(input) {
      const { status, headers, body } = await send(input, "text");
      return { status, headers, body };
    },
    download: (input) => send(input, "bytes"),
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
  plugin: { id: string; name: string; hosts: readonly string[]; http?: PluginHttpLimits };
  host: Pick<EngineHost, "storage">;
  limits: EngineLimits;
  signal?: AbortSignal;
}): PluginContext {
  const isCore = options.plugin.id === corePluginId;
  return {
    http: createPluginHttp({
      pluginName: options.plugin.name,
      hosts: isCore ? null : options.plugin.hosts,
      limits: options.limits,
      overrides: options.plugin.http,
      signal: options.signal,
    }),
    storage: prefixStorage(options.host.storage, isCore ? null : options.plugin.id),
    limits: options.limits,
    signal: options.signal,
  };
}
