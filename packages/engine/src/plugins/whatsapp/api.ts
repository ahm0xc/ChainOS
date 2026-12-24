import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export const graphVersion = "v27.0";
export const graphHost = "graph.facebook.com";
export const mediaHost = "lookaside.fbsbx.com";
export const apiBase = `https://${graphHost}/${graphVersion}`;

export const windowMessage =
  "WhatsApp only allows this within 24 hours of the person's last message to you. To message them now, send an approved template with the Send Template node.";

const rateLimitMessage = "WhatsApp is rate limiting these requests. Try again in a moment.";

const messagesByCode: Record<number, string> = {
  4: rateLimitMessage,
  10: "The access token is not allowed to do this. Give the system user the whatsapp_business_messaging and whatsapp_business_management permissions and full control of the WhatsApp account.",
  200: "The access token is not allowed to do this. Give the system user the whatsapp_business_messaging and whatsapp_business_management permissions and full control of the WhatsApp account.",
  190: "Meta did not accept the access token. It has expired or was removed. Create a new permanent system user token and update the plugin.",
  80007: rateLimitMessage,
  130429: rateLimitMessage,
  131026:
    "WhatsApp could not deliver to this number. Check that it is a WhatsApp number, written with its country code, and that the person has accepted the latest WhatsApp terms.",
  131030:
    "A test phone number can only message numbers on its recipient list. Add this number under API Setup in your Meta app.",
  131047: windowMessage,
  131048:
    "WhatsApp is limiting how much this number can send, because earlier messages were blocked or reported. Check its quality rating in WhatsApp Manager.",
  131056:
    "Too many messages were sent to this person in a short time. Wait a moment and try again.",
  132000:
    "The number of variables does not match the template. Check them with the List Templates node.",
  132001:
    "There is no approved template with this name and language. Check both with the List Templates node.",
  133010:
    "This phone number is not registered for the Cloud API yet. Register it in your Meta app under API Setup.",
};

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

export function recordsOf(value: JsonValue | undefined) {
  return Array.isArray(value) ? value.filter((item) => isRecord(item)) : [];
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.accessToken ?? "").trim();
  if (!token) throw new Error("The plugin has no access token.");
  if (!/^[\x21-\x7e]+$/.test(token)) {
    throw new Error("The access token has spaces or line breaks in it. Copy it again.");
  }
  return token;
}

export function appSecretOf(values: InstallValues | null | undefined) {
  const secret = (values?.appSecret ?? "").trim();
  if (!secret) throw new Error("The plugin has no app secret.");
  if (!/^[\x21-\x7e]+$/.test(secret)) {
    throw new Error("The app secret has spaces or line breaks in it. Copy it again.");
  }
  return secret;
}

function idOf(values: InstallValues | null | undefined, name: string, label: string) {
  const id = (values?.[name] ?? "").trim();
  if (!/^\d{5,30}$/.test(id)) {
    throw new Error(`The ${label} must be the long number shown under API Setup in your Meta app.`);
  }
  return id;
}

export function phoneNumberIdOf(values: InstallValues | null | undefined) {
  return idOf(values, "phoneNumberId", "phone number ID");
}

export function businessAccountIdOf(values: InstallValues | null | undefined) {
  return idOf(values, "businessAccountId", "WhatsApp Business Account ID");
}

export async function withoutSecrets<Result>(
  values: InstallValues | null | undefined,
  signal: AbortSignal | undefined,
  work: () => Promise<Result>,
) {
  try {
    return await work();
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw new Error(scrubbed(error instanceof Error ? error.message : String(error), values));
  }
}

function scrubbed(message: string, values: InstallValues | null | undefined) {
  return [values?.accessToken, values?.appSecret]
    .map((secret) => secret?.trim() ?? "")
    .filter(Boolean)
    .flatMap((secret) => [secret, encodeURIComponent(secret)])
    .reduce((clean, secret) => clean.replaceAll(secret, "***"), message);
}

export function errorMessageOf(code: number | null) {
  return code !== null && Object.hasOwn(messagesByCode, code) ? messagesByCode[code]! : null;
}

export function failureOf(status: number, body: JsonValue) {
  const error = recordOf(recordOf(body).error);
  const code = numberOf(error.code);
  const known = errorMessageOf(code);
  if (known) return known;
  if (status === 429) return rateLimitMessage;
  const detail =
    stringOf(recordOf(error.error_data).details) ??
    stringOf(error.error_user_msg) ??
    stringOf(error.message);
  if (!detail) return `WhatsApp rejected the request with status ${status}.`;
  return `WhatsApp rejected the request: ${detail} (error ${code ?? status}).`;
}

export type GraphCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  path: string;
  method?: "GET" | "POST";
  request?: Omit<PluginHttpRequest, "url" | "method">;
  appId?: string;
  signal?: AbortSignal;
};

export async function callGraph({
  http,
  values,
  path,
  method = "GET",
  request,
  appId,
  signal,
}: GraphCall): Promise<JsonRecord> {
  const bearer = appId ? `${appId}|${appSecretOf(values)}` : tokenOf(values);
  const response = await withoutSecrets(values, signal, () =>
    http.request({
      ...request,
      method,
      url: `${apiBase}/${path}`,
      headers: { ...request?.headers, Authorization: `Bearer ${bearer}` },
      failOnErrorStatus: false,
      sameOrigin: true,
    }),
  );
  const body = recordOf(response.body);
  if (response.status < 400 && !body.error) return body;
  if (appId && numberOf(recordOf(body.error).code) === 190) {
    throw new Error(
      "Meta did not accept the app secret. Copy it from App settings > Basic of the app that made the access token.",
    );
  }
  throw new Error(scrubbed(failureOf(response.status, body), values));
}
