import type { JsonValue } from "../../graph.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export const apiBase = "https://api.telegram.org";

const maxRateLimitWaitMs = 5000;
const tokenPattern = /^\d+:[\w-]+$/;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim();
  if (!token) throw new Error("The plugin has no bot token.");
  if (!tokenPattern.test(token)) {
    throw new Error(
      "The bot token does not look right. Copy the whole token BotFather gave you, such as 123456789:AAE...",
    );
  }
  return token;
}

// The token is part of every Telegram address, so no error may carry the address or the token.
export async function withoutToken<Result>(
  token: string,
  signal: AbortSignal | undefined,
  work: () => Promise<Result>,
) {
  try {
    return await work();
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    const message = error instanceof Error ? error.message : String(error);
    const clean = message
      .replace(/https?:\/\/api\.telegram\.org\S*/gi, "api.telegram.org")
      .replaceAll(token, "***")
      .replaceAll(encodeURIComponent(token), "***");
    throw new Error(clean);
  }
}

export function descriptionOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.description) : null;
}

export function failureOf(status: number, body: JsonValue) {
  if (status === 401 || status === 404) {
    return "Telegram did not accept the bot token. Update the plugin with a current token from BotFather.";
  }
  if (status === 429) return "Telegram is rate limiting these requests. Try again in a moment.";
  const description = descriptionOf(body);
  return description
    ? `Telegram rejected the request: ${description} (status ${status}).`
    : `Telegram rejected the request with status ${status}.`;
}

function retryDelayOf(body: JsonRecord) {
  const seconds = isRecord(body.parameters) ? numberOf(body.parameters.retry_after) : null;
  return seconds !== null && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

export type TelegramCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  method: string;
  request?: Omit<PluginHttpRequest, "url" | "method">;
  signal?: AbortSignal;
  isAccepted?: (description: string) => boolean;
};

export async function callTelegram({
  http,
  values,
  method,
  request,
  signal,
  isAccepted,
}: TelegramCall): Promise<JsonValue> {
  const token = tokenOf(values);
  let waitedMs = 0;
  for (;;) {
    const response = await withoutToken(token, signal, () =>
      http.request({
        ...request,
        method: "POST",
        url: `${apiBase}/bot${token}/${method}`,
        failOnErrorStatus: false,
        sameOrigin: true,
      }),
    );
    const body = isRecord(response.body) ? response.body : {};
    if (response.status < 400 && body.ok === true) return body.result ?? null;
    const description = descriptionOf(body);
    if (description && isAccepted?.(description)) return null;
    const delay = response.status === 429 ? retryDelayOf(body) : null;
    if (delay === null || waitedMs + delay > maxRateLimitWaitMs) {
      throw new Error(failureOf(response.status, body).replaceAll(token, "***"));
    }
    waitedMs += Math.max(delay, 1000);
    await sleep(delay, signal);
  }
}
