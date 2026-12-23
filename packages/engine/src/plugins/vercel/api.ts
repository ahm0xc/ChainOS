import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type VercelCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const apiBase = "https://api.vercel.com";

export const pageSize = 100;

export const maxListResults = 1000;

const maxRateLimitWaitMs = 5000;

const teamIdPrefix = "team_";

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("The plugin has no access token.");
  return token;
}

export function teamOf(values: InstallValues | null | undefined) {
  const team = (values?.team ?? "")
    .trim()
    .replace(/^(?:https?:\/\/)?vercel\.com\//i, "")
    .replace(/\/.*$/, "");
  return team || null;
}

export function teamQueryOf(values: InstallValues | null | undefined): Record<string, string> {
  const team = teamOf(values);
  if (!team) return {};
  return team.startsWith(teamIdPrefix) ? { teamId: team } : { slug: team };
}

function detailOf(body: JsonValue) {
  if (!isRecord(body)) return null;
  if (isRecord(body.error)) return stringOf(body.error.message);
  return stringOf(body.message);
}

function codeOf(body: JsonValue) {
  return isRecord(body) && isRecord(body.error) ? stringOf(body.error.code) : null;
}

function retryDelayOf(response: HttpResponseOutput, now: number) {
  const after = Number(response.headers["retry-after"]);
  if (Number.isFinite(after) && after >= 0) return Math.ceil(after * 1000);
  const reset = Number(response.headers["x-ratelimit-reset"]);
  if (!Number.isFinite(reset) || reset <= 0) return null;
  return Math.max(0, reset * 1000 - now);
}

function resetOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["x-ratelimit-reset"]);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString();
}

function failureOf(response: HttpResponseOutput, call: VercelCall) {
  const detail = detailOf(response.body);
  const { status } = response;
  const scope = teamOf(call.values)
    ? " Check that the token can reach the team saved in the plugin."
    : " If the project belongs to a team, add the team to the plugin.";
  if (status === 401 || codeOf(response.body) === "invalid_token") {
    return "Vercel did not accept the access token. It may have expired or been revoked. Update the plugin with a current token.";
  }
  if (status === 429) {
    const reset = resetOf(response);
    return reset
      ? `Vercel is rate limiting this token until ${reset}. Try again after that.`
      : "Vercel is rate limiting these requests. Try again in a moment.";
  }
  if (status === 403) {
    return `Vercel refused the request${detail ? `: ${detail}` : ""}.${scope}`;
  }
  if (status === 404) {
    return `Vercel could not find ${call.missing ?? "that resource"}.${scope}`;
  }
  return detail
    ? `Vercel rejected the request: ${detail} (status ${status}).`
    : `Vercel rejected the request with status ${status}.`;
}

export async function callVercel(call: VercelCall): Promise<JsonValue> {
  const headers = { Authorization: `Bearer ${tokenOf(call.values)}` };
  const query = { ...call.request.query, ...teamQueryOf(call.values) };
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      query,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 404 && call.allowMissing) return null;
    const delay = response.status === 429 ? retryDelayOf(response, Date.now()) : null;
    const canRetry = attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

function cursorOf(body: JsonValue) {
  const pagination = isRecord(body) && isRecord(body.pagination) ? body.pagination : null;
  const next = pagination?.next;
  return typeof next === "number" || typeof next === "string" ? String(next) : null;
}

// Vercel pages with a timestamp cursor and reports no total, so pages are read until one row
// past the limit is in hand. A page that adds nothing new ends the list, so a cursor Vercel
// ignores cannot loop forever.
export async function listItems(
  call: VercelCall & {
    max: number;
    itemsKey: string;
    cursorParam: string;
    idOf: (item: JsonValue) => string | null;
  },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  const seen = new Set<string>();
  const perPage = Math.min(pageSize, call.max + 1);
  let cursor: string | null = null;
  for (;;) {
    const body = await callVercel({
      ...call,
      request: {
        ...call.request,
        query: {
          ...call.request.query,
          limit: String(perPage),
          ...(cursor ? { [call.cursorParam]: cursor } : {}),
        },
      },
    });
    const page = isRecord(body) ? body[call.itemsKey] : null;
    const rows = Array.isArray(page) ? page : [];
    const fresh = rows.filter((row) => {
      const id = call.idOf(row);
      if (id === null || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    items.push(...fresh);
    cursor = cursorOf(body);
    if (items.length > call.max || cursor === null || fresh.length === 0) {
      return { items: items.slice(0, call.max), hasMore: items.length > call.max };
    }
  }
}
