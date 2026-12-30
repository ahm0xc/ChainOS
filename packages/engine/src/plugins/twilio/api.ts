import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type FormEntry = [name: string, value: string];

export type TwilioCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  url: string;
  method?: "GET" | "POST";
  query?: Record<string, string>;
  form?: FormEntry[];
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const apiHost = "api.twilio.com";

export const lookupHost = "lookups.twilio.com";

export const apiOrigin = `https://${apiHost}`;

export const lookupBase = `https://${lookupHost}/v2`;

export const pageSize = 1000;

export const maxListResults = 1000;

const rateLimitWaitMs = 1000;
const maxRetryWaitMs = 5000;
const maxRetries = 2;

const accountSidPattern = /^AC[0-9a-f]{32}$/i;

const credentialsFailure =
  "Twilio did not accept the credentials. Check the Account SID and the Auth Token, or the API key and its secret, then update the plugin.";

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function listOf(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

function valueOf(values: InstallValues | null | undefined, name: string) {
  return (values?.[name] ?? "").trim();
}

export function accountSidOf(values: InstallValues | null | undefined) {
  const accountSid = valueOf(values, "accountSid");
  if (!accountSid) throw new Error("The plugin has no Account SID.");
  if (!accountSidPattern.test(accountSid)) {
    throw new Error(
      "The Account SID starts with AC and has 34 characters. Copy it from the Twilio Console.",
    );
  }
  return accountSid;
}

export function authTokenOf(values: InstallValues | null | undefined) {
  return valueOf(values, "authToken") || null;
}

// An API key signs requests in place of the Auth Token when both of its parts are filled in.
export function credentialsOf(values: InstallValues | null | undefined) {
  const accountSid = accountSidOf(values);
  const keySid = valueOf(values, "apiKeySid");
  const keySecret = valueOf(values, "apiKeySecret");
  if (keySid || keySecret) {
    if (!keySid || !keySecret) {
      throw new Error("Enter both the API key SID and its secret, or leave both empty.");
    }
    return { accountSid, user: keySid, password: keySecret, usesApiKey: true };
  }
  const authToken = authTokenOf(values);
  if (!authToken) throw new Error("The plugin has no Auth Token or API key.");
  return { accountSid, user: accountSid, password: authToken, usesApiKey: false };
}

export function authorizationOf(values: InstallValues | null | undefined) {
  const { user, password } = credentialsOf(values);
  return { Authorization: basicOf(user, password) };
}

export function accountUrl(values: InstallValues | null | undefined, path: string) {
  return `${apiOrigin}/2010-04-01/Accounts/${accountSidOf(values)}${path}`;
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim().slice(0, 300) || null;
  if (!isRecord(body)) return null;
  const message = stringOf(body.message)?.trim().replace(/\.+$/, "") ?? null;
  const code = numberOf(body.code);
  if (!message) return code === null ? null : `error ${code}`;
  return code === null ? message : `${message} (error ${code})`;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : rateLimitWaitMs;
}

function isRetryable(response: HttpResponseOutput, method: string) {
  if (response.status === 429) return true;
  return method === "GET" && [502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, call: TwilioCall) {
  const { status } = response;
  const detail = detailOf(response.body);
  if (status === 401) return credentialsFailure;
  if (status === 403) {
    return `Twilio refused the request${detail ? `: ${detail}` : ""}. The account or the API key may not be allowed to do this.`;
  }
  if (status === 404) {
    return `Twilio could not find ${call.missing ?? "that item"}. Check the SID, and that it belongs to this account.`;
  }
  if (status === 429) {
    return "Twilio is rate limiting these requests. Try again in a moment.";
  }
  return detail
    ? `Twilio rejected the request: ${detail}.`
    : `Twilio rejected the request with status ${status}.`;
}

function basicOf(user: string, password: string) {
  const bytes = new TextEncoder().encode(`${user}:${password}`);
  return `Basic ${btoa(String.fromCharCode(...bytes))}`;
}

export async function callTwilio(call: TwilioCall): Promise<JsonValue> {
  const { user, password } = credentialsOf(call.values);
  const method = call.method ?? "GET";
  const headers: Record<string, string> = { Authorization: basicOf(user, password) };
  if (call.form) headers["Content-Type"] = "application/x-www-form-urlencoded";
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      method,
      url: call.url,
      headers,
      ...(call.query ? { query: call.query } : {}),
      ...(call.form ? { body: new URLSearchParams(call.form).toString() } : {}),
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

// Twilio pages with next_page_uri, a path on the API host that already carries the filters,
// and names the list after the resource, such as messages or calls.
export async function listAll(
  call: TwilioCall & { max: number; itemsKey: string },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let next: string | null = null;
  for (;;) {
    const body: JsonValue = await callTwilio(
      next
        ? { ...call, url: `${apiOrigin}${next}`, query: undefined }
        : {
            ...call,
            query: { ...call.query, PageSize: String(Math.min(pageSize, call.max + 1)) },
          },
    );
    const rows = isRecord(body) ? listOf(body[call.itemsKey]) : [];
    items.push(...rows);
    next = isRecord(body) ? stringOf(body.next_page_uri) : null;
    if (items.length > call.max) return { items: items.slice(0, call.max), hasMore: true };
    if (!next || rows.length === 0) return { items, hasMore: false };
  }
}
