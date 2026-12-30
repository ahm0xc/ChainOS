import type { JsonValue } from "./graph.ts";
import { assertPublicUrl } from "./network-guard.ts";
import { pinnedFetch } from "./pinned-fetch.ts";
import { codeFailureOf, httpFailureOf, withFailure } from "./retry.ts";
import type { Failure } from "./retry.ts";
import { sleep } from "./sleep.ts";

export type HttpRequestInput = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | Uint8Array | null;
  responseType?: "text" | "bytes" | "stream";
  timeoutMs: number;
  retries: number;
  failOnErrorStatus: boolean;
  maxResponseBytes: number;
  allowPrivateNetwork: boolean;
  allowHost?: (url: URL) => void;
  signal?: AbortSignal;
};

export type HttpResponseOutput = {
  status: number;
  headers: Record<string, string>;
  body: JsonValue;
};

export type HttpBytesResponse = HttpResponseOutput & {
  bytes: Uint8Array | null;
  stream?: ReadableStream<Uint8Array>;
};

const maxRedirects = 5;

const crossOriginHeaders = new Set([
  "accept",
  "accept-encoding",
  "accept-language",
  "content-type",
  "range",
  "user-agent",
]);

function isSameSite(from: URL, to: URL) {
  if (from.origin === to.origin) return true;
  const isUpgrade = from.protocol === "http:" && to.protocol === "https:";
  return isUpgrade && from.hostname === to.hostname && !from.port && !to.port;
}

// Any header can hold a credential, not only Authorization, so another site gets just the plain ones.
function headersForRedirect(headers: Record<string, string>, from: URL, to: URL) {
  if (isSameSite(from, to)) return headers;
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => crossOriginHeaders.has(name.toLowerCase())),
  );
}

async function readBytes(response: Response, maxBytes: number) {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw finalError(
        `The response is larger than ${Math.round(maxBytes / 1024 / 1024)} MB and was not read.`,
      );
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function parseBody(text: string, contentType: string): JsonValue {
  if (!contentType.includes("json")) return text;
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

function bodyOf(body: string | Uint8Array | null) {
  if (body === null || typeof body === "string") return body ?? undefined;
  return new Uint8Array(body);
}

function finalError(message: string) {
  return Object.assign(new Error(message), { isFinal: true });
}

function isFinal(error: unknown) {
  if (!(error instanceof Error)) return false;
  if ("isFinal" in error) return true;
  const code = "code" in error ? String(error.code) : "";
  return code.startsWith("ERR_INVALID") || code.startsWith("ERR_HTTP_INVALID");
}

function assertAllowedHost(input: HttpRequestInput, url: URL) {
  try {
    input.allowHost?.(url);
  } catch (error) {
    throw finalError(error instanceof Error ? error.message : String(error));
  }
}

// The timer runs only while a read is waiting, so a large download or a slow consumer is not cut off.
function withIdleTimeout(
  source: ReadableStream<Uint8Array>,
  timeoutMs: number,
  abort: (reason: Error) => void,
) {
  const reader = source.getReader();
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stalled = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            const error = withFailure(
              new Error(
                `The response stopped arriving for ${Math.round(timeoutMs / 1000)} seconds.`,
              ),
              { kind: "transient", reason: "a timeout", retryAfterMs: null },
            );
            reject(error);
            abort(error);
          }, timeoutMs);
        });
        try {
          const { done, value } = await Promise.race([reader.read(), stalled]);
          if (done) controller.close();
          else controller.enqueue(value);
        } finally {
          clearTimeout(timer);
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );
}

async function sendOnce(
  input: HttpRequestInput,
  signal: AbortSignal,
  abort: (reason: Error) => void,
): Promise<HttpBytesResponse> {
  let url = new URL(input.url);
  let method = input.method;
  let body = input.body;
  let headers = input.headers;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    assertAllowedHost(input, url);
    await assertPublicUrl(url, input.allowPrivateNetwork);
    const response = await pinnedFetch(url, {
      method,
      headers,
      body: method === "GET" ? undefined : bodyOf(body),
      signal,
      allowPrivateNetwork: input.allowPrivateNetwork,
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      const next = new URL(location, url);
      headers = headersForRedirect(headers, url, next);
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method === "POST")
      ) {
        method = "GET";
        body = null;
      }
      if (method !== "GET" && body?.length && !isSameSite(url, next)) {
        throw finalError(
          `The request was redirected to ${next.host}, and its body is not sent to another site. Use that address directly.`,
        );
      }
      url = next;
      continue;
    }
    const received = Object.fromEntries(response.headers.entries());
    if (input.responseType === "stream" && response.status < 400) {
      const stream = withIdleTimeout(
        response.body ?? new Response(new Uint8Array()).body!,
        input.timeoutMs,
        abort,
      );
      return { status: response.status, headers: received, body: "", bytes: null, stream };
    }
    const bytes = await readBytes(response, input.maxResponseBytes);
    if (input.responseType === "bytes" && response.status < 400) {
      return { status: response.status, headers: received, body: "", bytes };
    }
    return {
      status: response.status,
      headers: received,
      body: parseBody(new TextDecoder().decode(bytes), response.headers.get("content-type") ?? ""),
      bytes: null,
    };
  }
  throw finalError(`The request was redirected more than ${maxRedirects} times.`);
}

function describe(error: unknown, timeoutMs: number) {
  if (error instanceof Error) {
    if (error.name === "TimeoutError") {
      return `The request took longer than ${Math.round(timeoutMs / 1000)} seconds.`;
    }
    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : "";
    return `${error.message}${cause}`;
  }
  return String(error);
}

function networkFailureOf(
  error: unknown,
  retryable: boolean,
  timedOut: boolean,
  message: string,
): Failure {
  if (!retryable) return { kind: "permanent", reason: null, retryAfterMs: null };
  if (timedOut) return { kind: "transient", reason: "a timeout", retryAfterMs: null };
  if (message.startsWith("Could not find the address")) {
    return { kind: "rejected", reason: "a failed address lookup", retryAfterMs: null };
  }
  return (
    codeFailureOf(error) ?? { kind: "transient", reason: "a network error", retryAfterMs: null }
  );
}

export async function sendHttpRequest(input: HttpRequestInput): Promise<HttpBytesResponse> {
  let attempt = 0;
  for (;;) {
    // A streamed response is read after this returns, so this timer only covers the wait for it to start.
    const timeout = new AbortController();
    const timer = setTimeout(
      () => timeout.abort(new DOMException("The request timed out.", "TimeoutError")),
      input.timeoutMs,
    );
    const signal = input.signal ? AbortSignal.any([input.signal, timeout.signal]) : timeout.signal;
    let failure: string;
    let retryable = true;
    let kind: Failure;
    try {
      const response = await sendOnce(input, signal, (reason) => timeout.abort(reason)).finally(
        () => clearTimeout(timer),
      );
      if (!input.failOnErrorStatus || response.status < 400) return response;
      failure = `The request failed with status ${response.status}.`;
      retryable = response.status >= 500 || response.status === 429;
      kind = httpFailureOf(response.status, response.headers);
    } catch (error) {
      if (input.signal?.aborted) throw input.signal.reason;
      const timedOut = timeout.signal.aborted;
      failure = describe(timedOut ? timeout.signal.reason : error, input.timeoutMs);
      retryable =
        !isFinal(error) && !failure.includes("blocked because") && !failure.startsWith("Only http");
      kind = networkFailureOf(error, retryable, timedOut, failure);
    }
    if (!retryable || attempt >= input.retries) throw withFailure(new Error(failure), kind);
    await sleep(500 * 2 ** attempt, input.signal);
    attempt++;
  }
}
