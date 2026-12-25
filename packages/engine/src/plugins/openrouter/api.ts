import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export const apiBase = "https://openrouter.ai/api/v1";

export const maxTimeoutSeconds = 600;

export type OpenRouterCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
};

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const headerTextPattern = /^[\t\x20-\x7e\x80-\xff]*$/;

function headerTextOf(value: string | undefined, label: string) {
  const text = (value ?? "").trim();
  if (!headerTextPattern.test(text)) {
    throw new Error(
      `The ${label} has characters that cannot be sent to OpenRouter. Update the plugin and use plain letters, numbers and punctuation.`,
    );
  }
  return text;
}

export function headersOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no API key.");
  const referer = headerTextOf(values?.siteUrl, "Site URL");
  const title = headerTextOf(values?.appName, "App name");
  return {
    Authorization: `Bearer ${key}`,
    ...(referer ? { "HTTP-Referer": referer } : {}),
    ...(title ? { "X-Title": title } : {}),
  };
}

function detailOf(body: JsonValue) {
  if (!isRecord(body)) return null;
  const error = body.error;
  if (isRecord(error)) {
    const message = stringOf(error.message);
    const metadata = isRecord(error.metadata) ? error.metadata : null;
    const reason = metadata ? stringOf(metadata.raw) : null;
    if (message && reason && reason !== message && reason.length < 300) {
      return `${message} (${reason})`;
    }
    return message;
  }
  return stringOf(error);
}

function failureOf(status: number, body: JsonValue) {
  const detail = detailOf(body);
  if (status === 401) {
    return "OpenRouter did not accept the API key. Update the plugin with a current key.";
  }
  if (status === 402) {
    return "The OpenRouter account has not enough credits for this request. Add credits at openrouter.ai/credits.";
  }
  if (status === 403 && !detail) {
    return "OpenRouter refused the request. The key may not be allowed to use this model, or the input was flagged.";
  }
  if (status === 408) return "OpenRouter timed out while waiting for the model.";
  if (status === 429) {
    return "OpenRouter is rate limiting these requests. Try again in a moment, or pick another model.";
  }
  return detail
    ? `OpenRouter rejected the request: ${detail} (status ${status}).`
    : `OpenRouter rejected the request with status ${status}.`;
}

export function assertNoError(response: HttpResponseOutput) {
  const detail =
    isRecord(response.body) && "error" in response.body ? detailOf(response.body) : null;
  if (detail) throw new Error(`OpenRouter reported an error: ${detail}`);
}

export async function callOpenRouter({
  http,
  values,
  request,
}: OpenRouterCall): Promise<JsonValue> {
  const response = await http.request({
    ...request,
    headers: { ...headersOf(values), ...request.headers },
    failOnErrorStatus: false,
  });
  if (response.status >= 400) throw new Error(failureOf(response.status, response.body));
  assertNoError(response);
  return response.body;
}

export function usageOf(body: JsonRecord): JsonValue {
  const usage = isRecord(body.usage) ? body.usage : {};
  return {
    promptTokens: numberOf(usage.prompt_tokens),
    completionTokens: numberOf(usage.completion_tokens),
    totalTokens: numberOf(usage.total_tokens),
    cost: numberOf(usage.cost),
  };
}
