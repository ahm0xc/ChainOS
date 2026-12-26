import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { HttpMethod, InstallValues, PluginHttp } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type Values = InstallValues | null | undefined;

export type Call = { http: PluginHttp; installed: Values; signal?: AbortSignal };

export type JiraCall = {
  http: PluginHttp;
  values: Values;
  path: string;
  method?: HttpMethod;
  query?: Record<string, string>;
  json?: JsonValue;
  missing?: string;
  allowMissing?: boolean;
  needsAdmin?: boolean;
  signal?: AbortSignal;
};

export const apiHosts = ["*.atlassian.net", "*.jira.com"];

export const apiRoot = "/rest/api/3";

export const webhookRoot = "/rest/webhooks/1.0/webhook";

export const pageSize = 100;

export const maxListResults = 1000;

const sitePattern = /^[a-z0-9][a-z0-9-]*\.(?:atlassian\.net|jira\.com)$/;

const rateLimitWaitMs = 1000;
const maxRetryWaitMs = 5000;
const maxRetries = 2;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordOf(value: JsonValue | undefined) {
  return isRecord(value) ? value : null;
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

export function siteOf(values: Values) {
  const entered = (values?.site ?? "").trim().toLowerCase();
  if (!entered) throw new Error("The plugin has no site address.");
  const host = entered.replace(/^https?:\/\//, "").split(/[/?#]/)[0] ?? "";
  if (!sitePattern.test(host)) {
    throw new Error(
      `${entered} is not a Jira Cloud site. Use the address you open Jira at, such as acme.atlassian.net.`,
    );
  }
  return host;
}

export function baseUrlOf(values: Values) {
  return `https://${siteOf(values)}`;
}

export function authorizationOf(values: Values) {
  const email = (values?.email ?? "").trim();
  const token = (values?.apiToken ?? "").trim();
  if (!email) throw new Error("The plugin has no email address.");
  if (!token) throw new Error("The plugin has no API token.");
  const bytes = new TextEncoder().encode(`${email}:${token}`);
  return { Authorization: `Basic ${btoa(String.fromCharCode(...bytes))}` };
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim().slice(0, 300) || null;
  if (!isRecord(body)) return null;
  const messages = listOf(body.errorMessages).map(stringOf);
  const fields = Object.entries(recordOf(body.errors) ?? {}).map(([field, message]) =>
    typeof message === "string" ? `${field}: ${message}` : null,
  );
  const parts = [...messages, ...fields, stringOf(body.message)].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(" ").slice(0, 500) : null;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : rateLimitWaitMs;
}

function isRetryable(response: HttpResponseOutput, method: string) {
  if (response.status === 429) return true;
  return method === "GET" && [502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, call: JiraCall) {
  const { status } = response;
  const detail = detailOf(response.body);
  if (status === 401) {
    return "Jira did not accept the email address and the API token. Create a new token at id.atlassian.com under Security, API tokens, then update the plugin.";
  }
  if (status === 403) {
    return call.needsAdmin
      ? "Jira refused to change the webhook. Only a Jira admin can manage webhooks, so the API token must belong to an account with the Administer Jira permission."
      : `Jira refused the request${detail ? `: ${detail}` : ""}. Check that the account of the API token has permission to do this in the project.`;
  }
  if (status === 404) {
    return `Jira could not find ${call.missing ?? "that item"}. Check the key, and that the account of the API token can see it.`;
  }
  if (status === 429) return "Jira is rate limiting these requests. Try again in a moment.";
  return detail
    ? `Jira rejected the request: ${detail} (status ${status}).`
    : `Jira rejected the request with status ${status}.`;
}

export async function callJira(call: JiraCall): Promise<JsonValue> {
  const method = call.method ?? "GET";
  const url = `${baseUrlOf(call.values)}${call.path}`;
  const headers = { ...authorizationOf(call.values), Accept: "application/json" };
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      method,
      url,
      headers,
      ...(call.query ? { query: call.query } : {}),
      ...(call.json === undefined ? {} : { json: call.json }),
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 404 && call.allowMissing) return null;
    const delay = retryDelayOf(response);
    const canRetry =
      attempt < maxRetries && isRetryable(response, method) && delay <= maxRetryWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

// Jira pages these lists by offset. Some answer with a bare list and some wrap it under itemsKey.
export async function listByOffset(
  call: JiraCall & { max: number; itemsKey?: string },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  for (;;) {
    const wanted = Math.min(pageSize, call.max - items.length);
    const body = await callJira({
      ...call,
      query: { ...call.query, startAt: String(items.length), maxResults: String(wanted) },
    });
    const rows = isRecord(body) ? listOf(body[call.itemsKey ?? "values"]) : listOf(body);
    items.push(...rows);
    const total = isRecord(body) ? numberOf(body.total) : null;
    const isLast =
      rows.length < wanted ||
      (isRecord(body) && body.isLast === true) ||
      (total !== null && items.length >= total);
    if (isLast) return { items, hasMore: false };
    if (items.length >= call.max) return { items, hasMore: true };
  }
}

// The JQL search pages with a token and says isLast on the last page.
export async function searchIssues(
  call: Call & { jql: string; fields: string[]; max: number },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let nextPageToken: string | null = null;
  for (;;) {
    const body = await callJira({
      http: call.http,
      values: call.installed,
      signal: call.signal,
      method: "POST",
      path: `${apiRoot}/search/jql`,
      json: {
        jql: call.jql,
        fields: call.fields,
        maxResults: Math.min(pageSize, call.max - items.length),
        ...(nextPageToken ? { nextPageToken } : {}),
      },
    });
    const page = recordOf(body);
    const rows = listOf(page?.issues);
    items.push(...rows);
    nextPageToken = stringOf(page?.nextPageToken);
    const isLast = page?.isLast === true || !nextPageToken || rows.length === 0;
    if (isLast) return { items: items.slice(0, call.max), hasMore: false };
    if (items.length >= call.max) return { items: items.slice(0, call.max), hasMore: true };
  }
}
