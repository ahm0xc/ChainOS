import { callGoogle } from "../google/api.ts";
import type { GoogleCall, GoogleFailure, GoogleRequest, GoogleService } from "../google/api.ts";

export type DocsCall = Omit<GoogleCall, "service" | "request">;

export const docsBase = "https://docs.googleapis.com/v1/documents";
export const docsScopeUrl = "https://www.googleapis.com/auth/documents";
export const driveScopeUrl = "https://www.googleapis.com/auth/drive";
export const docsScope = "documents";
export const driveScope = "drive";
export const documentMimeType = "application/vnd.google-apps.document";

const reasons: [RegExp, (failure: GoogleFailure) => string][] = [
  [
    /not supported for this document/i,
    () =>
      "That file is not a Google Doc. A Word file opened in Docs has to be saved as a Google Doc first.",
  ],
  [
    /must be less than the end index|must be inside the bounds|Index \d+ must be/i,
    ({ detail }) => `That index is outside the document. ${detail ?? ""}`.trim(),
  ],
  [
    /PERMISSION_DENIED|does not have permission/i,
    () => "This Google account does not have permission to do that with this document.",
  ],
  [/Invalid requests\[\d+\]/, ({ detail }) => `Google Docs rejected the request: ${detail}`],
];

function readableOf(failure: GoogleFailure): GoogleFailure {
  const detail = failure.detail?.replace(/^Invalid requests\[\d+\]\.\w+: /, "") ?? null;
  return { ...failure, detail };
}

const docsService: GoogleService = {
  name: "Google Docs",
  apiName: "Google Docs API",
  baseUrl: docsBase,
  notFound: "that document",
  explain: (failure) =>
    failure.status === 401
      ? null
      : (reasons.find(([pattern]) => pattern.test(failure.text))?.[1](readableOf(failure)) ?? null),
};

export function callDocs(call: DocsCall & { request: GoogleRequest }) {
  return callGoogle({ ...call, service: docsService });
}

export function documentUrlOf(documentId: string, tabId?: string | null) {
  const url = `https://docs.google.com/document/d/${documentId}/edit`;
  return tabId ? `${url}?tab=${tabId}` : url;
}
