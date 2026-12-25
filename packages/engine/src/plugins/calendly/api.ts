import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type CalendlyCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  signal?: AbortSignal;
  deadline?: number;
};

export type CalendlyRequest = PluginHttpRequest & {
  missing?: string;
  allowStatuses?: number[];
};

export const apiBase = "https://api.calendly.com";

export const pageSize = 100;

export const maxListResults = 1000;

// Calendly counts requests per minute, so a limit can take up to this long to reset.
const rateLimitWaitMs = 60_000;

const serverErrorWaitMs = 1000;

const maxAttempts = 3;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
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

function secondsOf(header: string | undefined) {
  const seconds = header === undefined ? Number.NaN : Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

function retryDelayOf(response: HttpResponseOutput, readOnly: boolean) {
  const { status, headers } = response;
  const asked = secondsOf(headers["retry-after"]);
  if (status === 429) {
    return asked ?? secondsOf(headers["x-ratelimit-reset"]) ?? rateLimitWaitMs;
  }
  if (readOnly && [500, 502, 503, 504].includes(status)) return asked ?? serverErrorWaitMs;
  return null;
}

function detailOf(body: JsonValue) {
  const record = recordOf(body);
  const details = listOf(record.details).flatMap((item) => {
    const { parameter, message } = recordOf(item);
    if (typeof message !== "string") return [];
    return [typeof parameter === "string" ? `${parameter} ${message}` : message];
  });
  const text = [stringOf(record.message), ...details]
    .flatMap((part) => (part ? [part.trim().replace(/\.+$/, "")] : []))
    .join(": ");
  return text || null;
}

function failureOf(response: HttpResponseOutput, missing: string | undefined) {
  const { status, body } = response;
  const detail = detailOf(body);
  if (status === 401) {
    return "Calendly did not accept the personal access token. It may have been revoked. Update the plugin with a current token.";
  }
  if (status === 429) return "Calendly is rate limiting these requests. Try again later.";
  const required = listOf(recordOf(body).required_scopes).filter(
    (item) => typeof item === "string",
  );
  if (status === 403 && required.length > 0) {
    return `The token is missing the ${required.join(", ")} scope. Create a token in Calendly with it and update the plugin.`;
  }
  if (status === 403) {
    return `Calendly refused the request${detail ? `: ${detail}` : ""}. Check that your role and plan allow it.`;
  }
  if (status === 404) {
    return `Calendly could not find ${missing ?? "that resource"}. Check the ID and that the token may see it.`;
  }
  return detail
    ? `Calendly rejected the request: ${detail} (status ${status}).`
    : `Calendly rejected the request with status ${status}.`;
}

export async function requestCalendly(
  call: CalendlyCall,
  { missing, allowStatuses = [], ...request }: CalendlyRequest,
): Promise<HttpResponseOutput> {
  const headers = { Authorization: `Bearer ${tokenOf(call.values)}` };
  const readOnly = (request.method ?? "GET") === "GET";
  for (let attempt = 1; ; attempt++) {
    const response = await call.http.request({
      ...request,
      headers: { ...headers, ...request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400 || allowStatuses.includes(response.status)) return response;
    const delay = retryDelayOf(response, readOnly);
    const isPastDeadline =
      delay !== null && call.deadline !== undefined && Date.now() + delay >= call.deadline;
    if (delay === null || delay > rateLimitWaitMs || isPastDeadline || attempt >= maxAttempts) {
      throw new Error(failureOf(response, missing));
    }
    await sleep(delay, call.signal);
  }
}

export async function callCalendly(call: CalendlyCall, request: CalendlyRequest) {
  return (await requestCalendly(call, request)).body;
}

export function failureMessageOf(response: HttpResponseOutput) {
  return failureOf(response, undefined);
}

export async function resourceOf(call: CalendlyCall, request: CalendlyRequest) {
  return recordOf(recordOf(await callCalendly(call, request)).resource);
}

export async function listAll(call: CalendlyCall, request: CalendlyRequest, max: number) {
  const items: JsonValue[] = [];
  let pageToken: string | null = null;
  for (;;) {
    const body: JsonRecord = recordOf(
      await callCalendly(call, {
        ...request,
        query: {
          ...request.query,
          count: String(Math.min(pageSize, max - items.length)),
          ...(pageToken ? { page_token: pageToken } : {}),
        },
      }),
    );
    items.push(...listOf(body.collection));
    pageToken = stringOf(recordOf(body.pagination).next_page_token);
    if (items.length >= max) {
      return { items: items.slice(0, max), hasMore: pageToken !== null || items.length > max };
    }
    if (!pageToken) return { items, hasMore: false };
  }
}

export async function accountOf(call: CalendlyCall) {
  const user = await resourceOf(call, { url: `${apiBase}/users/me` });
  const uri = stringOf(user.uri);
  const organization = stringOf(user.current_organization);
  if (!uri || !organization) throw new Error("Calendly did not return the account.");
  return { uri, organization, name: stringOf(user.name), email: stringOf(user.email) };
}
