import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { HttpMethod, InstallValues, PluginHttp } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import { callOutlook } from "../outlook/api.ts";
import type { OutlookService, SaveInstalled } from "../outlook/api.ts";

export type ExcelCall = {
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  saveInstalled?: SaveInstalled;
  signal?: AbortSignal;
};

export type ExcelRequest = {
  method?: HttpMethod;
  url: string;
  query?: Record<string, string>;
  json?: JsonValue;
};

export const filesScope = "Files.ReadWrite";

const reasons: [RegExp, (detail: string | null) => string][] = [
  [
    /ItemAlreadyExists|NameAlreadyExists/i,
    (detail) => detail ?? "Something with that name already exists in the workbook.",
  ],
  [
    /EditModeCannotAcquireLock|Locked|FileOpenUserUnauthorized/i,
    () =>
      "The workbook is locked, most often because it is open in the Excel desktop app. Close it there, or turn on AutoSave, then try again.",
  ],
  [
    /AccessDenied|Unauthorized|Forbidden/i,
    () => "This Microsoft account does not have permission to do that with this workbook.",
  ],
  [
    /InvalidArgument|InvalidReference|BadRequest/i,
    (detail) => `Excel could not use those values. ${detail ?? ""}`.trim(),
  ],
  [
    /notSupported|UnsupportedWorkbook|WacEndpointNotFound/i,
    () =>
      "Excel cannot open this file through Microsoft Graph. It has to be an .xlsx workbook in OneDrive for work or school or in SharePoint. Personal OneDrive is not supported.",
  ],
];

function errorOf(response: HttpResponseOutput) {
  return isRecord(response.body) && isRecord(response.body.error) ? response.body.error : null;
}

function explain(response: HttpResponseOutput) {
  if (response.status === 404) return null;
  const error = errorOf(response);
  const inner = isRecord(error?.innerError) ? error.innerError : null;
  const codes = [error?.code, inner?.code].filter((code) => typeof code === "string").join(" ");
  const detail = typeof error?.message === "string" ? error.message : null;
  if (response.status === 429) return "Excel is rate limiting these requests. Try again shortly.";
  if (response.status === 503 || response.status === 504) {
    return "Excel took too long to answer. The change may still have been made, so check the workbook before running this again.";
  }
  const reason = reasons.find(([pattern]) => pattern.test(codes))?.[1](detail);
  if (reason) return reason;
  if (response.status === 403) return null;
  return detail
    ? `Excel rejected the request: ${detail} (status ${response.status}).`
    : `Excel rejected the request with status ${response.status}.`;
}

const excelService: OutlookService = {
  notFound: "Excel could not find that workbook, worksheet, table or range.",
  invalidId: "That is not a valid workbook ID.",
  explain,
};

function urlOf(request: ExcelRequest) {
  const query = Object.entries(request.query ?? {})
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  return query ? `${request.url}?${query}` : request.url;
}

export function callExcel(call: ExcelCall, request: ExcelRequest) {
  return callOutlook({
    http: call.http,
    installed: call.installed,
    saveInstalled: call.saveInstalled,
    signal: call.signal,
    scope: filesScope,
    service: excelService,
    request: {
      method: request.method,
      url: urlOf(request),
      ...(request.json !== undefined ? { json: request.json } : {}),
    },
  });
}

export function listIn(value: JsonValue | undefined) {
  return isRecord(value) && Array.isArray(value.value) ? value.value : [];
}
