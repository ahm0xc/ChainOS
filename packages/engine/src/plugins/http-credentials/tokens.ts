import type { JsonValue } from "../../graph.ts";
import type { HttpAuthContext, InstallValues, PluginHttp } from "../contract.ts";
import { cacheToken } from "../token-cache.ts";
import type { CachedToken } from "../token-cache.ts";

type Refreshed = CachedToken & { refreshToken: string | null };

type TokenResponse = {
  accessToken: string;
  expiresInMs: number | null;
  refreshToken: string | null;
};

const refreshMarginMs = 60_000;
const assumedLifetimeMs = 60 * 60_000;
const maxRotations = 5;
const reconnectHint = "Open Plugins, choose Reconnect on this credential, and sign in again.";

const refreshedTokens = new Map<string, Refreshed>();
const clientTokens = new Map<string, CachedToken>();
const pending = new Map<string, Promise<Refreshed>>();

function isRecord(value: JsonValue): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFresh(expiresAt: number) {
  return expiresAt - Date.now() > refreshMarginMs;
}

export function clientAuthOf(values: InstallValues) {
  return values.clientAuth === "header" ? "header" : "body";
}

export function tokenRequestOf(values: InstallValues, params: Record<string, string>) {
  const clientId = values.clientId?.trim() ?? "";
  const clientSecret = values.clientSecret?.trim() ?? "";
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };
  const body = new URLSearchParams(params);
  if (clientAuthOf(values) === "header") {
    const pair = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`;
    headers.Authorization = `Basic ${Buffer.from(pair, "utf8").toString("base64")}`;
  } else {
    body.set("client_id", clientId);
    if (clientSecret) body.set("client_secret", clientSecret);
  }
  return { headers, body: body.toString() };
}

export function tokenResponseOf(status: number, body: JsonValue): TokenResponse {
  const record = isRecord(body) ? body : {};
  if (status >= 400 || typeof record.access_token !== "string" || !record.access_token) {
    const detail =
      typeof record.error_description === "string"
        ? ` ${record.error_description}`
        : typeof record.error === "string"
          ? ` ${record.error}`
          : "";
    throw new Error(`The token URL did not return an access token (status ${status}).${detail}`);
  }
  const seconds = Number(record.expires_in);
  return {
    accessToken: record.access_token,
    expiresInMs: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
    refreshToken:
      typeof record.refresh_token === "string" && record.refresh_token
        ? record.refresh_token
        : null,
  };
}

async function requestToken(
  http: PluginHttp,
  values: InstallValues,
  params: Record<string, string>,
) {
  const tokenUrl = values.tokenUrl?.trim() ?? "";
  if (!tokenUrl) throw new Error("This credential has no token URL.");
  const response = await http.request({
    method: "POST",
    url: tokenUrl,
    ...tokenRequestOf(values, params),
    failOnErrorStatus: false,
    sameOrigin: true,
  });
  return tokenResponseOf(response.status, response.body);
}

function keyOf(values: InstallValues, secret: string) {
  return [values.tokenUrl ?? "", values.clientId ?? "", secret].join("\n");
}

// Follows the refreshes other runs already made from this refresh token, to the newest tokens known here.
function knownRefreshOf(values: InstallValues, refreshToken: string) {
  let current = refreshToken;
  let known: Refreshed | null = null;
  for (let hop = 0; hop < maxRotations; hop++) {
    const next = refreshedTokens.get(keyOf(values, current));
    if (!next) break;
    known = { ...next, refreshToken: next.refreshToken ?? current };
    if (isFresh(next.expiresAt) || !next.refreshToken || next.refreshToken === current) break;
    current = next.refreshToken;
  }
  return known;
}

function savedValuesOf(refreshed: Refreshed, savedRefresh: string): InstallValues {
  return {
    accessToken: refreshed.token,
    expiresAt: new Date(refreshed.expiresAt).toISOString(),
    ...(refreshed.refreshToken && refreshed.refreshToken !== savedRefresh
      ? { refreshToken: refreshed.refreshToken }
      : {}),
  };
}

// Two runs can hold the same refresh token. A service that swaps it on every use accepts it once,
// so the second run waits for the first and then reads what the first one received.
function refreshOnce(http: PluginHttp, values: InstallValues, refreshToken: string) {
  const key = keyOf(values, refreshToken);
  const running = pending.get(key);
  if (running) return running;
  const started = requestToken(http, values, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  })
    .then((response) => {
      const refreshed: Refreshed = {
        token: response.accessToken,
        expiresAt: Date.now() + (response.expiresInMs ?? assumedLifetimeMs),
        refreshToken: response.refreshToken,
      };
      cacheToken(refreshedTokens, key, refreshed);
      return refreshed;
    })
    .finally(() => pending.delete(key));
  pending.set(key, started);
  return started;
}

export async function signedInTokenOf({ values, http, save }: HttpAuthContext) {
  const saved = values.accessToken?.trim() ?? "";
  const expiresAt = Date.parse(values.expiresAt ?? "");
  if (saved && (Number.isNaN(expiresAt) || isFresh(expiresAt))) return saved;
  const savedRefresh = values.refreshToken?.trim() ?? "";
  if (!savedRefresh) {
    throw new Error(
      saved
        ? `The access token has expired and the service gave no refresh token. ${reconnectHint}`
        : `This credential is not signed in. ${reconnectHint}`,
    );
  }
  // A run that started before another run's refresh still holds the old tokens. Taking over the
  // newer ones keeps its own later refresh in step with what is stored.
  const known = knownRefreshOf(values, savedRefresh);
  if (known && known.token !== saved) {
    await save(savedValuesOf(known, savedRefresh)).catch(() => undefined);
  }
  if (known && isFresh(known.expiresAt)) return known.token;
  const latestRefresh = known?.refreshToken ?? savedRefresh;
  let refreshed: Refreshed;
  try {
    refreshed = await refreshOnce(http, values, latestRefresh);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message} ${reconnectHint}`);
  }
  // The token is already in use by now, so a failed save must not fail the request with it.
  await save(savedValuesOf(refreshed, latestRefresh)).catch(() => undefined);
  return refreshed.token;
}

export async function clientTokenOf(http: PluginHttp, values: InstallValues) {
  const scope = (values.scopes ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .join(" ");
  const key = keyOf(values, `${values.clientSecret ?? ""}\n${scope}`);
  const cached = clientTokens.get(key);
  if (cached && isFresh(cached.expiresAt)) return cached.token;
  const response = await requestToken(http, values, {
    grant_type: "client_credentials",
    ...(scope ? { scope } : {}),
  });
  cacheToken(clientTokens, key, {
    token: response.accessToken,
    expiresAt: Date.now() + (response.expiresInMs ?? assumedLifetimeMs),
  });
  return response.accessToken;
}
