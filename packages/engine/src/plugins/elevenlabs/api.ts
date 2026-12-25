import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";
import { mimeHeaderOf } from "../files.ts";
import type { FileValue } from "../files.ts";

export type JsonRecord = { [key: string]: JsonValue };

export const apiBase = "https://api.elevenlabs.io";

export const maxTimeoutSeconds = 600;

export type ElevenLabsCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
};

export type Upload = { name: string; mimeType: string; bytes: Uint8Array };

export type FormPart = { name: string; value: string } | { name: string; file: Upload };

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function booleanOf(value: JsonValue | undefined) {
  return typeof value === "boolean" ? value : null;
}

export function headersOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim();
  if (!key) throw new Error("The plugin has no API key.");
  return { "xi-api-key": key };
}

function detailOf(body: JsonValue) {
  if (!isRecord(body)) return null;
  const detail = body.detail;
  if (typeof detail === "string") return detail;
  if (isRecord(detail)) return stringOf(detail.message) ?? stringOf(detail.status);
  if (Array.isArray(detail)) {
    const messages = detail.flatMap((item) => {
      if (!isRecord(item)) return [];
      const message = stringOf(item.msg);
      const place = Array.isArray(item.loc) ? item.loc.filter((part) => part !== "body") : [];
      if (!message) return [];
      return [place.length > 0 ? `${place.join(".")}: ${message}` : message];
    });
    return messages.length > 0 ? messages.join("; ") : null;
  }
  return null;
}

function lacksPermission(body: JsonValue) {
  const detail = isRecord(body) && isRecord(body.detail) ? body.detail : null;
  return [detail?.status, detail?.code].some(
    (code) => code === "missing_permissions" || code === "insufficient_permissions",
  );
}

export function isPermissionError(error: unknown) {
  return error instanceof Error && "lacksPermission" in error && error.lacksPermission === true;
}

function errorOf(status: number, body: JsonValue) {
  return Object.assign(new Error(failureOf(status, body)), {
    lacksPermission: lacksPermission(body),
  });
}

export function failureOf(status: number, body: JsonValue) {
  const detail = detailOf(body);
  if (status === 401 && !lacksPermission(body)) {
    return "ElevenLabs did not accept the API key. Update the plugin with a current key.";
  }
  if (status === 402) {
    return "The ElevenLabs account does not have enough credits for this request. Upgrade the plan or wait for the credits to reset.";
  }
  if (status === 403 || lacksPermission(body)) {
    return detail
      ? `ElevenLabs refused the request: ${detail}`
      : "ElevenLabs refused the request. The key may lack the permission for this endpoint, or the plan may not include this feature.";
  }
  if (status === 404) {
    return detail
      ? `ElevenLabs could not find it: ${detail}`
      : "ElevenLabs could not find the voice or model. Check the ID.";
  }
  if (status === 429) {
    return "ElevenLabs is rate limiting these requests, or too many run at once. Try again in a moment.";
  }
  return detail
    ? `ElevenLabs rejected the request: ${detail} (status ${status}).`
    : `ElevenLabs rejected the request with status ${status}.`;
}

export async function callElevenLabs({
  http,
  values,
  request,
}: ElevenLabsCall): Promise<JsonValue> {
  const response = await http.request({
    ...request,
    headers: { ...headersOf(values), ...request.headers },
    failOnErrorStatus: false,
  });
  if (response.status >= 400) throw errorOf(response.status, response.body);
  return response.body;
}

export async function downloadAudio({
  http,
  values,
  request,
  name,
}: ElevenLabsCall & { name: string }): Promise<{
  file: FileValue;
  headers: Record<string, string>;
}> {
  const response = await http.downloadFile(
    {
      ...request,
      headers: { ...headersOf(values), ...request.headers },
      failOnErrorStatus: false,
    },
    { name },
  );
  if (response.status >= 400) throw errorOf(response.status, response.body);
  if (!response.file) throw new Error("ElevenLabs did not return any audio.");
  return { file: response.file, headers: response.headers };
}

function headerValue(value: string) {
  return value.replace(/["\\\r\n]/g, "_");
}

export function formDataOf(parts: FormPart[]) {
  const boundary = `chainos-${crypto.randomUUID()}`;
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const name = headerValue(part.name);
    if ("file" in part) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${headerValue(part.file.name)}"\r\nContent-Type: ${mimeHeaderOf(part.file.mimeType)}\r\n\r\n`,
        ),
        Buffer.from(part.file.bytes),
        Buffer.from("\r\n"),
      );
    } else {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${part.value}\r\n`,
        ),
      );
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    bytes: new Uint8Array(Buffer.concat(chunks)),
  };
}

export function costOf(headers: Record<string, string>) {
  const value = Number(headers["character-cost"] ?? "");
  return headers["character-cost"] !== undefined && Number.isFinite(value) ? value : null;
}

export function requestIdOf(headers: Record<string, string>) {
  return headers["request-id"] ?? null;
}
