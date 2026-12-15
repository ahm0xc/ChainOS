import { callGoogle } from "../google/api.ts";
import type { GoogleCall, GoogleFailure, GoogleRequest, GoogleService } from "../google/api.ts";

export type SheetsCall = Omit<GoogleCall, "service" | "request">;

export const sheetsBase = "https://sheets.googleapis.com/v4/spreadsheets";

const reasons: [RegExp, (failure: GoogleFailure) => string][] = [
  [
    /protected cell|protected range/i,
    () => "Those cells are protected, and this Google account is not allowed to edit them.",
  ],
  [
    /exceeds grid limits/i,
    ({ detail }) =>
      `That range is outside the sheet. ${detail ?? "Add rows or columns to the sheet first."}`,
  ],
  [
    /already exists/i,
    ({ detail }) => detail ?? "A sheet with that name already exists in the spreadsheet.",
  ],
  [/Unable to parse range/i, ({ detail }) => `Google Sheets could not read the range. ${detail}`],
  [
    /PERMISSION_DENIED|does not have permission/i,
    () => "This Google account does not have permission to do that with this spreadsheet.",
  ],
  [/Invalid requests\[\d+\]/, ({ detail }) => `Google Sheets rejected the request: ${detail}`],
];

function readableOf(failure: GoogleFailure): GoogleFailure {
  const detail = failure.detail?.replace(/^Invalid requests\[\d+\]\.\w+: /, "") ?? null;
  return { ...failure, detail };
}

const sheetsService: GoogleService = {
  name: "Google Sheets",
  apiName: "Google Sheets API",
  baseUrl: sheetsBase,
  notFound: "that spreadsheet",
  explain: (failure) =>
    failure.status === 401
      ? null
      : (reasons.find(([pattern]) => pattern.test(failure.text))?.[1](readableOf(failure)) ?? null),
};

export function callSheets(call: SheetsCall & { request: GoogleRequest }) {
  return callGoogle({ ...call, service: sheetsService });
}
