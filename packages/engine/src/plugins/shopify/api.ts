import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp } from "../contract.ts";
import { cacheToken } from "../token-cache.ts";
import type { CachedToken } from "../token-cache.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type Values = InstallValues | null | undefined;

export type Call = { http: PluginHttp; installed: Values; signal?: AbortSignal };

export type ShopifyCall = {
  http: PluginHttp;
  values: Values;
  query: string;
  variables?: JsonRecord;
  signal?: AbortSignal;
};

type Credentials = { shop: string; clientId: string; clientSecret: string };

type Token = { token: string; isMinted: boolean };

type Rejection = { message: string; code: string | null; extensions: JsonRecord | null };

export const apiVersion = "2026-10";

export const apiHosts = ["*.myshopify.com"];

export const maxListResults = 1000;

const shopSuffix = ".myshopify.com";
const handlePattern = /^[a-z0-9][a-z0-9-]*$/;
const adminUrlPattern = /admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/;

const costCode = "MAX_COST_EXCEEDED";

const tokenLifetimeSeconds = 86_399;
const refreshMarginMs = 5 * 60_000;
const throttleWaitMs = 1000;
const maxThrottleWaitMs = 10_000;
const maxThrottleRetries = 3;

const setupHint =
  "Open the app in the Shopify Dev Dashboard, add the scope to a new version, release it and approve the change on the store.";

const customerDataHint =
  "The app is not allowed to read customer data yet. Open the app in the Shopify Dev Dashboard, go to Settings, then Access requests, choose Manage next to Protected customer data access, select the customer data with name, address, email and phone, and request access.";

const tokenCache = new Map<string, CachedToken>();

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

export function recordOf(value: JsonValue | undefined) {
  return isRecord(value) ? value : null;
}

export function shopOf(values: Values) {
  const entered = (values?.shop ?? "").trim().toLowerCase();
  if (!entered) throw new Error("The plugin has no store address.");
  const fromAdmin = adminUrlPattern.exec(entered)?.[1];
  const host = entered.replace(/^https?:\/\//, "").split(/[/?#]/)[0] ?? "";
  const handle =
    fromAdmin ?? (host.endsWith(shopSuffix) ? host.slice(0, -shopSuffix.length) : host);
  if (!handlePattern.test(handle)) {
    throw new Error(
      `${entered} is not a Shopify store address. Use the myshopify.com address, such as my-store.myshopify.com, and not the store's own domain. It is in the Shopify admin under Settings, Domains.`,
    );
  }
  return `${handle}${shopSuffix}`;
}

export function shopHandleOf(values: Values) {
  return shopOf(values).slice(0, -shopSuffix.length);
}

export function adminUrlOf(values: Values, path: string) {
  return `https://admin.shopify.com/store/${shopHandleOf(values)}/${path}`;
}

export function clientSecretOf(values: Values) {
  const secret = (values?.clientSecret ?? "").trim();
  if (!secret) throw new Error("The plugin has no client secret.");
  return secret;
}

function savedTokenOf(values: Values) {
  return (values?.accessToken ?? "").trim() || null;
}

function credentialsOf(values: Values): Credentials {
  const clientId = (values?.clientId ?? "").trim();
  if (!clientId) throw new Error("The plugin has no client ID.");
  return { shop: shopOf(values), clientId, clientSecret: clientSecretOf(values) };
}

function cacheKeyOf(credentials: Credentials) {
  return `${credentials.shop}:${credentials.clientId}:${credentials.clientSecret}`;
}

function tokenFailureOf(response: HttpResponseOutput, shop: string) {
  const body = recordOf(response.body);
  const code = stringOf(body?.error) ?? "";
  const detail =
    stringOf(body?.error_description) ?? (typeof response.body === "string" ? response.body : "");
  const known = `${code} ${detail}`;
  if (known.includes("shop_not_permitted")) {
    return `Shopify does not let this app sign in to ${shop}, because the app and the store are not in the same Shopify organization. Create the app in the Dev Dashboard of the organization that owns the store.`;
  }
  if (known.includes("app_not_installed")) {
    return `The app is not installed on ${shop}. Open the app in the Shopify Dev Dashboard, choose Install app and pick this store.`;
  }
  if (known.includes("application_cannot_be_found")) {
    return "Shopify has no app with this client ID. Copy the Client ID again from the Settings page of the app in the Dev Dashboard. It is not the number in the address of that page.";
  }
  if (known.includes("invalid_client") || response.status === 401) {
    return "Shopify did not accept the client ID and client secret. Copy both again from the Settings page of the app in the Dev Dashboard.";
  }
  if (response.status === 404) {
    return `Shopify has no store at ${shop}. Check the store address of the plugin.`;
  }
  const shown = detail.replace(/\s+/g, " ").trim().slice(0, 200);
  return shown
    ? `Shopify did not give the plugin an access token: ${shown} (status ${response.status}).`
    : `Shopify did not give the plugin an access token (status ${response.status}).`;
}

async function mintToken(http: PluginHttp, credentials: Credentials) {
  const response = await http.request({
    method: "POST",
    url: `https://${credentials.shop}/admin/oauth/access_token`,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
    }).toString(),
    failOnErrorStatus: false,
  });
  const body = recordOf(response.body);
  const token = stringOf(body?.access_token);
  if (response.status >= 400 || !token) {
    throw new Error(tokenFailureOf(response, credentials.shop));
  }
  const seconds = numberOf(body?.expires_in) ?? tokenLifetimeSeconds;
  return { token, expiresAt: Date.now() + seconds * 1000 };
}

// An app made in the Dev Dashboard has no lasting token. Its client ID and secret are traded for
// one that lives a day, which is kept in memory and replaced shortly before it runs out.
async function tokenOf(http: PluginHttp, values: Values): Promise<Token> {
  const saved = savedTokenOf(values);
  if (saved) return { token: saved, isMinted: false };
  const credentials = credentialsOf(values);
  const key = cacheKeyOf(credentials);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt - Date.now() > refreshMarginMs) {
    return { token: cached.token, isMinted: true };
  }
  const fresh = await mintToken(http, credentials);
  cacheToken(tokenCache, key, fresh);
  return { token: fresh.token, isMinted: true };
}

function forgetToken(values: Values) {
  tokenCache.delete(cacheKeyOf(credentialsOf(values)));
}

export function forgetAllTokens() {
  tokenCache.clear();
}

function rejectionsOf(body: JsonValue): Rejection[] {
  const errors = recordOf(body)?.errors;
  if (typeof errors === "string") return [{ message: errors, code: null, extensions: null }];
  return listOf(errors).flatMap((error) => {
    if (!isRecord(error)) return [];
    const extensions = recordOf(error.extensions);
    return [
      {
        message: stringOf(error.message) ?? "The request failed.",
        code: stringOf(extensions?.code),
        extensions,
      },
    ];
  });
}

function throttleDelayOf(body: JsonValue) {
  const cost = recordOf(recordOf(recordOf(body)?.extensions)?.cost);
  const status = recordOf(cost?.throttleStatus);
  const needed = numberOf(cost?.requestedQueryCost);
  const available = numberOf(status?.currentlyAvailable);
  const rate = numberOf(status?.restoreRate);
  if (needed === null || available === null || !rate) return throttleWaitMs;
  return Math.max(throttleWaitMs, Math.ceil(((needed - available) / rate) * 1000));
}

function retryAfterOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : throttleWaitMs;
}

// Shopify lists every scope that would do, starting with the usual one, so only that one is
// named.
function scopeOf(rejection: Rejection) {
  const required = stringOf(rejection.extensions?.requiredAccess) ?? rejection.message;
  return /`([a-z_]+)`/.exec(required)?.[1] ?? null;
}

function deniedOf(rejection: Rejection) {
  const scope = scopeOf(rejection);
  return scope
    ? `The app is missing the ${scope} scope. ${setupHint}`
    : `The app is not allowed to do this: ${rejection.message} ${setupHint}`;
}

function isHiddenField(rejection: Rejection) {
  return rejection.code === null && /not approved to use the .+ field/i.test(rejection.message);
}

function isHiddenObject(rejection: Rejection) {
  return rejection.code === null && /not approved to (access|use) /i.test(rejection.message);
}

function statusFailureOf(response: HttpResponseOutput, values: Values, isMinted: boolean) {
  const { status } = response;
  const shop = shopOf(values);
  if (status === 401) {
    return isMinted
      ? `Shopify did not accept the access token of the app on ${shop}. Check that the app is still installed on the store.`
      : "Shopify did not accept the Admin API access token. Check that it was copied in full and that the app is still installed on the store.";
  }
  if (status === 402) return `The store ${shop} is frozen until its Shopify bill is paid.`;
  if (status === 403) {
    return `Shopify refused the request to ${shop}. Check that the app is installed on the store and has the scopes this node needs.`;
  }
  if (status === 404)
    return `Shopify has no store at ${shop}. Check the store address of the plugin.`;
  if (status === 423) return `The store ${shop} is locked. Contact Shopify support to unlock it.`;
  if (status === 429) return "Shopify is rate limiting these requests. Try again in a moment.";
  const first = rejectionsOf(response.body)[0];
  return first
    ? `Shopify rejected the request: ${first.message} (status ${status}).`
    : `Shopify rejected the request with status ${status}.`;
}

function rejectionFailureOf(rejections: Rejection[]) {
  const denied = rejections.find((rejection) => rejection.code === "ACCESS_DENIED");
  if (denied) return deniedOf(denied);
  if (rejections.some((rejection) => rejection.code === "THROTTLED")) {
    return "Shopify is rate limiting these requests. Try again in a moment.";
  }
  if (rejections.some(isHiddenObject)) return customerDataHint;
  const messages = [...new Set(rejections.map((rejection) => rejection.message))];
  const isTooCostly = rejections.some((rejection) => rejection.code === costCode);
  return `Shopify rejected the request: ${messages.join("; ")}${isTooCostly ? ` (${costCode})` : ""}`;
}

export function isTooCostly(error: unknown) {
  return error instanceof Error && error.message.includes(costCode);
}

async function send(call: ShopifyCall): Promise<JsonRecord> {
  const url = `https://${shopOf(call.values)}/admin/api/${apiVersion}/graphql.json`;
  let hasRenewed = false;
  for (let attempt = 0; ; attempt++) {
    const { token, isMinted } = await tokenOf(call.http, call.values);
    const response = await call.http.request({
      method: "POST",
      url,
      headers: { "X-Shopify-Access-Token": token },
      json: { query: call.query, variables: call.variables ?? {} },
      failOnErrorStatus: false,
    });
    if (response.status === 401 && isMinted && !hasRenewed) {
      forgetToken(call.values);
      hasRenewed = true;
      continue;
    }
    const canWait = attempt < maxThrottleRetries;
    if (response.status === 429 && canWait && retryAfterOf(response) <= maxThrottleWaitMs) {
      await sleep(retryAfterOf(response), call.signal);
      continue;
    }
    if (response.status >= 400) {
      throw new Error(statusFailureOf(response, call.values, isMinted));
    }
    const rejections = rejectionsOf(response.body);
    // Shopify blanks each customer field the app may not read and reports it as an error. The
    // rest of the answer is good, so it is kept, with those fields empty.
    const isUsable = recordOf(response.body)?.data != null && rejections.every(isHiddenField);
    if (isUsable) return recordOf(response.body) ?? {};
    const isThrottled = rejections.some((rejection) => rejection.code === "THROTTLED");
    const delay = throttleDelayOf(response.body);
    if (isThrottled && canWait && delay <= maxThrottleWaitMs) {
      await sleep(delay, call.signal);
      continue;
    }
    throw new Error(rejectionFailureOf(rejections));
  }
}

export async function callShopify(call: ShopifyCall): Promise<JsonRecord> {
  return recordOf((await send(call)).data) ?? {};
}

export async function callShopifyWithCost(call: ShopifyCall) {
  const body = await send(call);
  return {
    data: recordOf(body.data) ?? {},
    cost: recordOf(recordOf(body.extensions)?.cost),
  };
}

function problemOf(error: JsonValue) {
  if (!isRecord(error)) return null;
  const message = stringOf(error.message);
  if (!message) return null;
  const field = listOf(error.field)
    .map((part) => (typeof part === "string" ? part : null))
    .filter((part): part is string => part !== null && part !== "input")
    .pop();
  return field && !message.toLowerCase().includes(field.toLowerCase())
    ? `${field}: ${message}`
    : message;
}

export function problemsOf(payload: JsonRecord | null) {
  if (!payload) return [];
  return Object.entries(payload)
    .filter(([key]) => key.endsWith("serErrors"))
    .flatMap(([, errors]) => listOf(errors).map(problemOf))
    .filter((problem): problem is string => problem !== null);
}

export async function mutate(
  call: ShopifyCall & { name: string; doing: string },
): Promise<JsonRecord> {
  const data = await callShopify(call);
  const payload = recordOf(data[call.name]);
  const problems = problemsOf(payload);
  if (problems.length > 0) {
    throw new Error(`Shopify could not ${call.doing}: ${problems.join("; ")}`);
  }
  if (!payload) throw new Error(`Shopify could not ${call.doing}.`);
  return payload;
}

export function nodesOf(connection: JsonValue | undefined) {
  return listOf(recordOf(connection)?.nodes).filter(isRecord);
}

export function hasNextPageOf(connection: JsonValue | undefined) {
  return recordOf(recordOf(connection)?.pageInfo)?.hasNextPage === true;
}

// Shopify refuses a query whose worst case costs over 1000 points, whatever it ends up
// returning. A page that is refused for that is asked for again at half the size.
export async function listNodes(
  call: ShopifyCall & { field: string; max: number; pageSize: number },
): Promise<{ items: JsonRecord[]; hasMore: boolean }> {
  const items: JsonRecord[] = [];
  let pageSize = call.pageSize;
  let cursor: string | null = null;
  for (;;) {
    const first = Math.min(pageSize, call.max - items.length);
    let data: JsonRecord;
    try {
      data = await callShopify({ ...call, variables: { ...call.variables, first, after: cursor } });
    } catch (error) {
      if (!isTooCostly(error) || pageSize === 1) throw error;
      pageSize = Math.max(1, Math.floor(pageSize / 2));
      continue;
    }
    const connection = recordOf(data[call.field]);
    const pageInfo = recordOf(connection?.pageInfo);
    items.push(...nodesOf(connection));
    cursor = stringOf(pageInfo?.endCursor);
    const hasNext = pageInfo?.hasNextPage === true && cursor !== null;
    if (!hasNext || items.length >= call.max) {
      return { items: items.slice(0, call.max), hasMore: hasNext };
    }
  }
}
