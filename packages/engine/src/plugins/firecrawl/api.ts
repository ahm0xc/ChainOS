import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type FirecrawlCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  missing?: string;
  signal?: AbortSignal;
};

export const apiBase = "https://api.firecrawl.dev/v2";

export const maxTimeoutSeconds = 300;

export const maxWaitSeconds = 600;

const timeoutMarginMs = 10_000;
const maxRateLimitWaitMs = 5000;
const statusTimeoutMs = 60_000;
const maxStatusPages = 200;
const maxCrawlBytes = 50 * 1024 * 1024;
const pollSteps = [2000, 2000, 3000, 5000];

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function listOf(value: JsonValue | undefined) {
  return Array.isArray(value) ? value : [];
}

export function headersOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no API key.");
  return { Authorization: `Bearer ${key}` };
}

export function httpTimeoutOf(seconds: number) {
  return seconds * 1000 + timeoutMarginMs;
}

function problemOf(value: JsonValue) {
  if (typeof value === "string") return value;
  if (!isRecord(value)) return null;
  const message = stringOf(value.message);
  if (!message) return null;
  const path = listOf(value.path).filter((part) => typeof part !== "object");
  return path.length > 0 ? `${path.join(".")}: ${message}` : message;
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim() || null;
  if (!isRecord(body)) return null;
  const error = stringOf(body.error) ?? stringOf(body.message);
  const problems = listOf(body.details)
    .map(problemOf)
    .filter((problem) => problem !== null);
  if (problems.length === 0) return error;
  return error ? `${error}: ${problems.join("; ")}` : problems.join("; ");
}

export function failureOf(status: number, body: JsonValue, missing?: string) {
  const detail = detailOf(body);
  if (status === 401) {
    return "Firecrawl did not accept the API key. Update the plugin with a current key.";
  }
  if (status === 402) {
    return "The Firecrawl account does not have enough credits for this request. Upgrade the plan or wait for the credits to reset.";
  }
  if (status === 403) {
    return detail
      ? `Firecrawl refused the request: ${detail}`
      : "Firecrawl refused the request. The plan may not include this feature, or the site may not be allowed.";
  }
  if (status === 404) {
    return `Firecrawl could not find ${missing ?? "that resource"}.${detail ? ` ${detail}` : ""}`;
  }
  if (status === 408) {
    return "Firecrawl ran out of time on this page. Raise the timeout, or try again.";
  }
  if (status === 429) {
    return "Firecrawl is rate limiting these requests, or too many run at once. Try again in a moment.";
  }
  return detail
    ? `Firecrawl rejected the request: ${detail} (status ${status}).`
    : `Firecrawl rejected the request with status ${status}.`;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

function firecrawlError(status: number, body: JsonValue, missing?: string) {
  return Object.assign(new Error(failureOf(status, body, missing)), { status });
}

function isTransient(error: unknown) {
  const status = error instanceof Error && "status" in error ? error.status : null;
  if (typeof status !== "number") return true;
  return status === 408 || status === 429 || status >= 500;
}

export function keepingId(hint: string) {
  return (error: unknown): never => {
    if (!(error instanceof Error)) throw error;
    throw new Error(`${error.message} ${hint}`, { cause: error });
  };
}

export async function callFirecrawl(call: FirecrawlCall): Promise<JsonRecord> {
  const headers = headersOf(call.values);
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    const body = isRecord(response.body) ? response.body : {};
    if (response.status < 400) {
      if (body.success === false) throw firecrawlError(response.status, body, call.missing);
      return body;
    }
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw firecrawlError(response.status, response.body, call.missing);
    await sleep(delay, call.signal);
  }
}

export type CrawlRead = {
  status: string;
  total: number;
  completed: number;
  creditsUsed: number;
  expiresAt: string | null;
  pages: JsonValue[];
  hasMore: boolean;
  nextCursor: string | null;
};

export function isCrawlRunning(status: string) {
  return status === "scraping";
}

function skipOf(url: string) {
  const skip = Number(new URL(url, apiBase).searchParams.get("skip") ?? Number.NaN);
  return Number.isInteger(skip) && skip >= 0 ? skip : null;
}

// A crawl is read by polling. While it runs Firecrawl always hands back a next link, so the
// link is only followed once the crawl is over, to collect the pages that did not fit in one reply.
export async function readCrawl(
  call: Omit<FirecrawlCall, "request" | "missing"> & {
    id: string;
    waitMs: number;
    maxPages: number;
    skip?: number;
    pollMs?: number[];
  },
): Promise<CrawlRead> {
  const { http, values, signal } = call;
  const steps = call.pollMs ?? pollSteps;
  const deadline = Date.now() + call.waitMs;
  const read = (url: string) =>
    callFirecrawl({
      http,
      values,
      signal,
      missing: "that crawl. It may have expired, since Firecrawl keeps results for 24 hours",
      request: { url, timeoutMs: statusTimeoutMs },
    });
  const first = `${apiBase}/crawl/${encodeURIComponent(call.id)}`;
  const skip = call.skip ?? 0;
  const start = skip > 0 ? `${first}?skip=${skip}` : first;
  let latest: JsonRecord | null = null;
  for (let poll = 0; ; poll++) {
    let failure: unknown = null;
    try {
      latest = await read(start);
      if (!isCrawlRunning(stringOf(latest.status) ?? "")) break;
    } catch (error) {
      if (signal?.aborted || !isTransient(error)) throw error;
      failure = error;
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      if (latest) break;
      throw failure;
    }
    await sleep(Math.min(steps[Math.min(poll, steps.length - 1)] ?? 5000, left), signal);
  }
  const summary = latest;
  const status = stringOf(summary.status) ?? "";
  const pages = [...listOf(summary.data)];
  let bytes = JSON.stringify(pages).length;
  let next = stringOf(summary.next);
  let replyStart = skip;
  let beforeReply = 0;
  if (!isCrawlRunning(status)) {
    for (let page = 1; next && pages.length < call.maxPages && page < maxStatusPages; page++) {
      if (bytes > maxCrawlBytes) break;
      let body: JsonRecord;
      try {
        body = await read(`${first}${new URL(next, first).search}`);
      } catch (error) {
        if (signal?.aborted) throw error;
        break;
      }
      replyStart = skipOf(next) ?? skip + pages.length;
      beforeReply = pages.length;
      const found = listOf(body.data);
      bytes += JSON.stringify(found).length;
      pages.push(...found);
      next = stringOf(body.next);
    }
  }
  const isCut = pages.length > call.maxPages;
  const hasMore = isCut || (!isCrawlRunning(status) && next !== null);
  const resume = isCut
    ? replyStart + call.maxPages - beforeReply
    : ((next ? skipOf(next) : null) ?? skip + pages.length);
  return {
    status,
    total: numberOf(summary.total) ?? 0,
    completed: numberOf(summary.completed) ?? 0,
    creditsUsed: numberOf(summary.creditsUsed) ?? 0,
    expiresAt: stringOf(summary.expiresAt),
    pages: pages.slice(0, call.maxPages),
    hasMore,
    nextCursor: hasMore ? String(resume) : null,
  };
}
