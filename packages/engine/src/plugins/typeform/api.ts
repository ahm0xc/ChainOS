import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type Scope =
  | "accounts:read"
  | "forms:read"
  | "forms:write"
  | "responses:read"
  | "responses:write"
  | "webhooks:write"
  | "workspaces:read";

export type TypeformCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  path: string;
  request?: Omit<PluginHttpRequest, "url">;
  scope?: Scope;
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const apiHosts = ["api.typeform.com", "api.eu.typeform.com", "api.typeform.eu"];

export const formPageSize = 200;

export const maxListResults = 1000;

const rateLimitWaitMs = 1000;
const maxRateLimitWaitMs = 5000;
const maxRateLimitRetries = 2;

const tokenFailureCodes = ["AUTHENTICATION_ERROR", "INVALID_AUTHORIZATION", "UNAUTHORIZED"];

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function listOf(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("The plugin has no personal access token.");
  return token;
}

export function apiBaseOf(values: InstallValues | null | undefined) {
  const entered = (values?.apiBase ?? "").trim().toLowerCase();
  if (!entered) return `https://${apiHosts[0]}`;
  const host = entered
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    ?.trim();
  if (!host || !apiHosts.includes(host)) {
    throw new Error(
      `The API address of the plugin must be one of ${apiHosts.join(", ")}. Leave it empty unless your Typeform account is in the EU data center.`,
    );
  }
  return `https://${host}`;
}

export function authorizationOf(values: InstallValues | null | undefined) {
  return { Authorization: `Bearer ${tokenOf(values)}` };
}

function detailOf(body: JsonValue) {
  if (!isRecord(body)) return null;
  const first = listOf(body.details).find(isRecord);
  const specific = first ? stringOf(first.description) : null;
  return specific ?? stringOf(body.description);
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : rateLimitWaitMs;
}

const tokenFailure =
  "Typeform did not accept the personal access token. Create a new one in Typeform under Account, Personal tokens, then update the plugin. Accounts in the EU data center also need the API address set in the plugin.";

function failureOf(response: HttpResponseOutput, call: TypeformCall) {
  const detail = detailOf(response.body);
  const code = isRecord(response.body) ? stringOf(response.body.code) : null;
  const { status } = response;
  if (status === 401 || (code && tokenFailureCodes.includes(code))) return tokenFailure;
  if (status === 403) {
    return call.scope
      ? `The token is not allowed to do this. Create a personal token in Typeform with the ${call.scope} scope and update the plugin.`
      : `Typeform refused the request${detail ? `: ${detail}` : ""}. Check the scopes of the token.`;
  }
  if (status === 404) {
    return `Typeform could not find ${call.missing ?? "that resource"}. Check the ID and that the token belongs to the account that owns it.`;
  }
  if (status === 429) {
    return "Typeform is rate limiting these requests. It allows two a second for each account, so try again in a moment.";
  }
  return detail
    ? `Typeform rejected the request: ${detail} (status ${status}).`
    : `Typeform rejected the request with status ${status}.`;
}

export async function callTypeform(call: TypeformCall): Promise<JsonValue> {
  const url = `${apiBaseOf(call.values)}${call.path}`;
  const headers = authorizationOf(call.values);
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      url,
      headers: { ...headers, ...call.request?.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 404 && call.allowMissing) return null;
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt < maxRateLimitRetries && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

export async function listPages(
  call: TypeformCall & { max: number },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  for (let page = 1; ; page++) {
    const body = await callTypeform({
      ...call,
      request: {
        ...call.request,
        query: {
          ...call.request?.query,
          page: String(page),
          page_size: String(formPageSize),
        },
      },
    });
    const received = isRecord(body) ? listOf(body.items) : [];
    const pageCount = isRecord(body) ? (numberOf(body.page_count) ?? 1) : 1;
    items.push(...received);
    const isLastPage = received.length === 0 || page >= pageCount;
    if (items.length >= call.max) {
      return { items: items.slice(0, call.max), hasMore: items.length > call.max || !isLastPage };
    }
    if (isLastPage) return { items, hasMore: false };
  }
}
