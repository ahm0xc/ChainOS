import { maxRetryWaitMs } from "./graph.ts";
import type { NodeRetry, RetryBackoff, RetryOn } from "./graph.ts";

// rejected: the service turned the request away before acting on it, so another try cannot repeat it.
// transient: another try may work, but the first one may already have taken effect.
export type FailureKind = "rejected" | "transient" | "permanent";

export type Failure = { kind: FailureKind; reason: string | null; retryAfterMs: number | null };

export type RetryPolicy = {
  maxTries: number;
  waitMs: number;
  backoff: RetryBackoff;
  maxWaitMs: number;
  jitter: boolean;
  on: RetryOn | "legacy";
};

export type RequestOutcome = { method: string; failure: Failure | null };

export type FailureObserver = (outcome: RequestOutcome) => void;

const unknownFailure: Failure = { kind: "permanent", reason: null, retryAfterMs: null };

const rejectedCodes: Record<string, string> = {
  ECONNREFUSED: "a refused connection",
  EAI_AGAIN: "a failed address lookup",
  ENOTFOUND: "a failed address lookup",
  ENETUNREACH: "an unreachable network",
  EHOSTUNREACH: "an unreachable network",
  UND_ERR_CONNECT_TIMEOUT: "a connection timeout",
  "08001": "a refused database connection",
  "08004": "a refused database connection",
  "40001": "a database conflict",
  "40P01": "a database deadlock",
  "53300": "a full database",
  "55P03": "a database lock",
  "57P03": "a database that is starting",
  ER_LOCK_DEADLOCK: "a database deadlock",
  ER_LOCK_WAIT_TIMEOUT: "a database lock",
  ER_CON_COUNT_ERROR: "a full database",
  ER_TOO_MANY_USER_CONNECTIONS: "a full database",
};

const transientCodes: Record<string, string> = {
  ECONNRESET: "a dropped connection",
  ETIMEDOUT: "a timeout",
  EPIPE: "a dropped connection",
  ECONNABORTED: "a dropped connection",
  UND_ERR_SOCKET: "a dropped connection",
  UND_ERR_HEADERS_TIMEOUT: "a timeout",
  UND_ERR_BODY_TIMEOUT: "a timeout",
  "08000": "a database connection error",
  "08003": "a database connection error",
  "08006": "a database connection error",
  "57014": "a database timeout",
  "57P01": "a database restart",
  "57P02": "a database restart",
  PROTOCOL_CONNECTION_LOST: "a dropped database connection",
  ER_QUERY_INTERRUPTED: "a database timeout",
};

export function classifiedError(message: string, failure: Failure) {
  return Object.assign(new Error(message), { failure });
}

export function withFailure<T extends Error>(error: T, failure: Failure) {
  return Object.assign(error, { failure });
}

function chainOf(error: unknown) {
  const chain: unknown[] = [];
  let current = error;
  while (current && typeof current === "object" && chain.length < 5) {
    chain.push(current);
    current = "cause" in current ? current.cause : null;
  }
  return chain;
}

function isFailure(value: unknown): value is Failure {
  return typeof value === "object" && value !== null && "kind" in value && "retryAfterMs" in value;
}

export function attachedFailureOf(error: unknown): Failure | null {
  for (const link of chainOf(error)) {
    if (typeof link === "object" && link && "failure" in link && isFailure(link.failure)) {
      return link.failure;
    }
  }
  return null;
}

export function codeFailureOf(error: unknown): Failure | null {
  for (const link of chainOf(error)) {
    const code = typeof link === "object" && link && "code" in link ? String(link.code) : undefined;
    if (code === undefined) continue;
    const rejected = rejectedCodes[code];
    if (rejected) return { kind: "rejected", reason: rejected, retryAfterMs: null };
    const transient = transientCodes[code];
    if (transient) return { kind: "transient", reason: transient, retryAfterMs: null };
  }
  return null;
}

// The error a node throws wins. Plugins often turn a failed request into their own error, so
// without one the last request the node sent tells what went wrong.
export function failureOf(error: unknown, lastRequest: Failure | null = null): Failure {
  return attachedFailureOf(error) ?? codeFailureOf(error) ?? lastRequest ?? unknownFailure;
}

const readMethods = new Set(["GET", "HEAD", "OPTIONS", "PROPFIND", "REPORT"]);

function mayHaveActed(outcome: RequestOutcome) {
  if (readMethods.has(outcome.method.toUpperCase())) return false;
  return outcome.failure === null || outcome.failure.kind !== "rejected";
}

// Plugins turn a failed request into a plain Error. A SyntaxError or TypeError comes from the code
// or the data, so the request before it does not explain it.
function isPlainError(error: unknown) {
  return error instanceof Error && error.constructor === Error;
}

// One try of a node. A request that went through, or a tool the node called, may already have
// acted, so a later refusal in the same try no longer means that nothing happened.
export function createTryLog() {
  let last: RequestOutcome | null = null;
  let acted = false;
  return {
    observe(outcome: RequestOutcome) {
      if (last && mayHaveActed(last)) acted = true;
      last = outcome;
    },
    noteAction() {
      acted = true;
    },
    failureOf(error: unknown): Failure {
      const failure = failureOf(error, isPlainError(error) ? (last?.failure ?? null) : null);
      if (!acted || failure.kind !== "rejected") return failure;
      return { ...failure, kind: "transient", reason: "an earlier request in the same try" };
    },
  };
}

export type TryLog = ReturnType<typeof createTryLog>;

export function refusedPausePayload(reason: string) {
  return { refusedPause: reason };
}

export function refusedPauseOf(payload: unknown) {
  if (typeof payload !== "object" || payload === null || !("refusedPause" in payload)) return null;
  return typeof payload.refusedPause === "string" ? payload.refusedPause : null;
}

function isRateLimited(status: number, headers: Record<string, string>) {
  return status === 429 || (status === 403 && headers["x-ratelimit-remaining"] === "0");
}

function secondsOf(value: string | undefined) {
  if (value === undefined || !/^\s*\d+(\.\d+)?\s*$/.test(value)) return null;
  return Number(value);
}

function untilOf(time: number, now: number) {
  return Math.max(0, Math.ceil(time - now));
}

export function retryAfterOf(
  status: number,
  headers: Record<string, string>,
  now = Date.now(),
): number | null {
  const milliseconds = secondsOf(headers["retry-after-ms"]);
  if (milliseconds !== null) return Math.ceil(milliseconds);
  const retryAfter = headers["retry-after"];
  const seconds = secondsOf(retryAfter);
  if (seconds !== null) return Math.ceil(seconds * 1000);
  const date = retryAfter ? Date.parse(retryAfter) : Number.NaN;
  if (!Number.isNaN(date)) return untilOf(date, now);
  if (!isRateLimited(status, headers)) return null;
  const resetAfter =
    secondsOf(headers["x-ratelimit-reset-after"]) ?? secondsOf(headers["ratelimit-reset"]);
  if (resetAfter !== null) return Math.ceil(resetAfter * 1000);
  // Services send this either as seconds to wait or as the epoch second the limit resets at.
  const reset = secondsOf(headers["x-ratelimit-reset"]);
  if (reset === null) return null;
  if (reset > 1e12) return untilOf(reset, now);
  if (reset > 1e9) return untilOf(reset * 1000, now);
  return Math.ceil(reset * 1000);
}

export function httpFailureOf(
  status: number,
  headers: Record<string, string>,
  now = Date.now(),
): Failure {
  const reason = isRateLimited(status, headers) ? "a rate limit" : `a ${status} response`;
  const retryAfterMs = retryAfterOf(status, headers, now);
  if (isRateLimited(status, headers) || status === 408 || status === 425 || status === 503) {
    return { kind: "rejected", reason, retryAfterMs };
  }
  if (status >= 500 && status !== 501 && status !== 505) {
    return { kind: "transient", reason, retryAfterMs };
  }
  return { kind: "permanent", reason, retryAfterMs: null };
}

export function retryPolicyOf(retry: NodeRetry | undefined): RetryPolicy | null {
  if (!retry) return null;
  return {
    maxTries: retry.maxTries,
    waitMs: retry.waitMs,
    backoff: retry.backoff ?? "fixed",
    maxWaitMs: Math.min(retry.maxWaitMs ?? maxRetryWaitMs, maxRetryWaitMs),
    jitter: retry.jitter ?? false,
    on: retry.on ?? "legacy",
  };
}

function plainWaitOf(policy: RetryPolicy, failedTries: number) {
  const steps =
    policy.backoff === "exponential"
      ? 2 ** (failedTries - 1)
      : policy.backoff === "linear"
        ? failedTries
        : 1;
  if (policy.backoff === "fixed") return policy.waitMs;
  return Math.min(policy.waitMs * steps, policy.maxWaitMs);
}

// Jitter picks a time between half and all of the wait, so nodes that failed together spread out.
export function backoffWaitOf(policy: RetryPolicy, failedTries: number, random = Math.random) {
  const wait = plainWaitOf(policy, failedTries);
  return policy.jitter ? Math.round(wait * (0.5 + random() * 0.5)) : wait;
}

export function nextWaitOf(
  policy: RetryPolicy,
  failedTries: number,
  failure: Failure,
  random = Math.random,
) {
  const backoff = backoffWaitOf(policy, failedTries, random);
  const asked = policy.on === "legacy" ? null : failure.retryAfterMs;
  if (asked === null || asked <= backoff) return { waitMs: backoff, retryAfter: false };
  return { waitMs: asked, retryAfter: true };
}

export function mayWaitLonger(policy: RetryPolicy, inlineWaitMs: number) {
  return policy.on !== "legacy" || plainWaitOf(policy, policy.maxTries - 1) > inlineWaitMs;
}

export function shouldReplaceHttpRetries(retry: NodeRetry | undefined) {
  return retry?.on !== undefined;
}

export function notRetriedReasonOf(policy: RetryPolicy, failure: Failure): string | null {
  if (policy.on === "any" || policy.on === "legacy" || failure.kind === "rejected") return null;
  if (failure.kind === "transient") {
    return policy.on === "transient"
      ? null
      : `Not retried, because after ${failure.reason ?? "this error"} the action may already have happened.`;
  }
  return failure.reason
    ? `Not retried, because ${failure.reason} will not change on another try.`
    : "Not retried, because only network errors, timeouts, rate limits and server errors are retried.";
}

const durationUnits: [number, string][] = [
  [24 * 60 * 60_000, "day"],
  [60 * 60_000, "hour"],
  [60_000, "minute"],
  [1000, "second"],
];

export function durationTextOf(ms: number) {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const [size, unit] = durationUnits.find(([size]) => ms >= size) ?? [1000, "second"];
  const amount = Math.max(1, Math.round(ms / size));
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}
