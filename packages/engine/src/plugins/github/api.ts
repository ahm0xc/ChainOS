import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type Permission =
  | "Actions"
  | "Contents"
  | "Issues"
  | "Metadata"
  | "Pull requests"
  | "Webhooks";

export type GitHubCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  permission?: Permission;
  writes?: boolean;
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const apiBase = "https://api.github.com";

export const pageSize = 100;

const maxPages = 30;

export const maxListResults = 1000;

const apiVersion = "2022-11-28";

const maxRateLimitWaitMs = 5000;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim().replace(/^(Bearer|token)\s+/i, "");
  if (!token) throw new Error("The plugin has no access token.");
  return token;
}

function problemOf(value: JsonValue) {
  if (typeof value === "string") return value;
  if (!isRecord(value)) return null;
  const message = stringOf(value.message);
  if (message) return message;
  const field = stringOf(value.field);
  const code = stringOf(value.code);
  return field && code ? `${field} is ${code.replace(/_/g, " ")}` : null;
}

function detailOf(body: JsonValue) {
  if (!isRecord(body)) return null;
  const message = stringOf(body.message);
  const problems = Array.isArray(body.errors)
    ? body.errors.map(problemOf).filter((problem) => problem !== null)
    : [];
  if (problems.length === 0) return message;
  return message ? `${message}: ${problems.join("; ")}` : problems.join("; ");
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

function isRateLimited(response: HttpResponseOutput) {
  if (response.status === 429) return true;
  if (response.status !== 403) return false;
  return (
    response.headers["x-ratelimit-remaining"] === "0" ||
    response.headers["retry-after"] !== undefined
  );
}

function resetOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["x-ratelimit-reset"]);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString();
}

function failureOf(response: HttpResponseOutput, call: GitHubCall) {
  const detail = detailOf(response.body);
  const { status } = response;
  if (status === 401) {
    return "GitHub did not accept the access token. It may have expired or been revoked. Update the plugin with a current token.";
  }
  if (isRateLimited(response)) {
    const reset = resetOf(response);
    return reset
      ? `GitHub is rate limiting this token until ${reset}. Try again after that.`
      : "GitHub is rate limiting these requests. Try again in a moment.";
  }
  const access = call.writes ? "Read and write" : "Read";
  const hint = call.permission
    ? ` Check that the token can reach this repository and has the ${call.permission} permission set to ${access}.`
    : " Check that the token can reach this repository.";
  if (status === 403) {
    return `GitHub refused the request${detail ? `: ${detail}` : ""}.${hint}`;
  }
  if (status === 404) {
    return `GitHub could not find ${call.missing ?? "that resource"}.${hint}`;
  }
  return detail
    ? `GitHub rejected the request: ${detail} (status ${status}).`
    : `GitHub rejected the request with status ${status}.`;
}

export async function callGitHub(call: GitHubCall): Promise<JsonValue> {
  const headers = {
    Authorization: `Bearer ${tokenOf(call.values)}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": apiVersion,
    "User-Agent": "Chainos",
  };
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 404 && call.allowMissing) return null;
    const delay = retryDelayOf(response);
    const canRetry =
      isRateLimited(response) && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

function pageOf(body: JsonValue, itemsKey: string | undefined) {
  if (Array.isArray(body)) return body;
  const items = isRecord(body) && itemsKey ? body[itemsKey] : null;
  return Array.isArray(items) ? items : [];
}

// GitHub pages by number and has no reliable total, so pages are read until one row past the
// limit is in hand. keep drops rows after the fact, such as pull requests in an issue list.
export async function listItems(
  call: GitHubCall & {
    max: number;
    itemsKey?: string;
    keep?: (item: JsonValue) => boolean;
  },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  const perPage = Math.min(pageSize, call.max + 1);
  for (let page = 1; ; page++) {
    const body = await callGitHub({
      ...call,
      request: {
        ...call.request,
        query: { ...call.request.query, per_page: String(perPage), page: String(page) },
      },
    });
    const rows = pageOf(body, call.itemsKey);
    items.push(...(call.keep ? rows.filter(call.keep) : rows));
    if (rows.length < perPage || items.length > call.max) {
      return { items: items.slice(0, call.max), hasMore: items.length > call.max };
    }
    if (page >= maxPages) return { items, hasMore: true };
  }
}
