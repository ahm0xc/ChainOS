import type { JsonValue } from "../../graph.ts";
import { sleep } from "../../sleep.ts";
import {
  accessTokenOf,
  callGoogle,
  failureOf,
  forgetAccessToken,
  isRecord,
} from "../google/api.ts";
import type { GoogleCall, GoogleFailure, GoogleRequest, GoogleService } from "../google/api.ts";

export type FormsCall = Omit<GoogleCall, "service" | "request">;

export const formsBase = "https://forms.googleapis.com/v1/forms";
export const formsBodyScope = "https://www.googleapis.com/auth/forms.body";
export const formsBodyReadScope = "https://www.googleapis.com/auth/forms.body.readonly";
export const formsResponsesScope = "https://www.googleapis.com/auth/forms.responses.readonly";

const retryDelayMs = 1500;

const reasons: [RegExp, (failure: GoogleFailure) => string][] = [
  [
    /forms-notifications@system\.gserviceaccount\.com|cloud pub\/sub|pubsub|topic/i,
    ({ detail }) =>
      detail
        ? `Google Forms could not use that Pub/Sub topic: ${detail}`
        : "Google Forms could not publish to that Pub/Sub topic. Grant Pub/Sub Publisher to forms-notifications@system.gserviceaccount.com on the topic.",
  ],
  [
    /PERMISSION_DENIED|does not have permission/i,
    () => "This Google account does not have permission to access that form.",
  ],
  [
    /ALREADY_EXISTS|already exists/i,
    ({ detail }) =>
      detail
        ? `Google Forms already has a matching resource: ${detail}`
        : "That watch already exists on this form.",
  ],
  [
    /FAILED_PRECONDITION/i,
    ({ detail }) =>
      detail
        ? `Google Forms could not complete that change: ${detail}`
        : "Google Forms rejected the change because the form state does not allow it.",
  ],
  [
    /INVALID_ARGUMENT/i,
    ({ detail }) =>
      detail
        ? `Google Forms rejected the request: ${detail}`
        : "Google Forms rejected the request.",
  ],
];

const formsService: GoogleService = {
  name: "Google Forms",
  apiName: "Google Forms API",
  baseUrl: formsBase,
  notFound: "that form or response",
  explain: (failure) =>
    failure.status === 401
      ? null
      : (reasons.find(([pattern]) => pattern.test(failure.text))?.[1](failure) ?? null),
};

export function callForms(call: FormsCall & { request: GoogleRequest }) {
  return callGoogle({ ...call, service: formsService });
}

function isScopeInsufficient(body: JsonValue) {
  const err = isRecord(body) && isRecord(body.error) ? body.error : null;
  return /SCOPE_INSUFFICIENT|insufficient authentication scopes/i.test(JSON.stringify(err ?? {}));
}

async function sendOptional(
  call: FormsCall,
  scope: string,
  method: "GET" | "DELETE",
  path: string,
  ignore: (status: number, body: JsonValue) => boolean,
) {
  let refreshed = false;
  let retried = false;
  for (;;) {
    const token = await accessTokenOf(call.http, call.installed);
    const response = await call.http.request({
      method,
      url: `${formsBase}${path}`,
      headers: { Authorization: `Bearer ${token}` },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 401 && !refreshed) {
      refreshed = true;
      forgetAccessToken(call.installed);
      continue;
    }
    if ((response.status === 429 || response.status === 503) && !retried) {
      retried = true;
      await sleep(retryDelayMs, call.signal);
      continue;
    }
    if (ignore(response.status, response.body)) return null;
    throw new Error(failureOf(formsService, response, scope));
  }
}

export function tryFetchForm(call: FormsCall, formId: string) {
  return sendOptional(
    call,
    formsBodyReadScope,
    "GET",
    `/${encodeURIComponent(formId)}`,
    (status, body) => status === 403 && isScopeInsufficient(body),
  );
}

export async function deleteWatchIfPresent(call: FormsCall, formId: string, watchId: string) {
  await sendOptional(
    call,
    formsBodyScope,
    "DELETE",
    `/${encodeURIComponent(formId)}/watches/${encodeURIComponent(watchId)}`,
    (status) => status === 404,
  );
}

export function isAlreadyExistsError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /already has a matching resource|already exists/i.test(message);
}
