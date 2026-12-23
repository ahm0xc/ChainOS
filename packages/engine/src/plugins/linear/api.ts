import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttp } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type LinearCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  query: string;
  variables?: JsonRecord;
  missing?: string;
  allowMissing?: boolean;
  needsAdmin?: boolean;
};

export type Connection = { nodes: JsonValue[]; hasNextPage: boolean; endCursor: string | null };

export const apiHost = "api.linear.app";

export const apiUrl = `https://${apiHost}/graphql`;

export const pageSize = 50;

export const maxListResults = 1000;

const oauthTokenPrefix = "lin_oauth_";

const missingPattern = /entity not found|could not find/i;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordOf(value: JsonValue | undefined) {
  return isRecord(value) ? value : null;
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

export function keyOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no API key.");
  return key;
}

// Linear takes a personal API key bare and an OAuth token as a bearer token.
export function authorizationOf(values: InstallValues | null | undefined) {
  const key = keyOf(values);
  return { Authorization: key.startsWith(oauthTokenPrefix) ? `Bearer ${key}` : key };
}

function problemsOf(body: JsonValue) {
  return listOf(isRecord(body) ? body.errors : null)
    .filter(isRecord)
    .map((problem) => {
      const extensions = recordOf(problem.extensions);
      return {
        message: stringOf(problem.message),
        shown: stringOf(extensions?.userPresentableMessage),
        code: stringOf(extensions?.code),
      };
    });
}

function resetOf(response: HttpResponseOutput) {
  const time = Number(
    response.headers["x-ratelimit-endpoint-requests-reset"] ??
      response.headers["x-ratelimit-requests-reset"],
  );
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : null;
}

function isMissing(response: HttpResponseOutput) {
  return problemsOf(response.body).some((problem) =>
    missingPattern.test(`${problem.message} ${problem.shown}`),
  );
}

function failureOf(response: HttpResponseOutput, call: LinearCall) {
  const problems = problemsOf(response.body);
  const codes = problems.map((problem) => problem.code);
  const first = problems[0];
  const detail = first?.shown ?? first?.message ?? null;
  const { status } = response;
  if (status === 401 || codes.includes("AUTHENTICATION_ERROR")) {
    return "Linear did not accept the API key. Create a new one in Linear under Settings, Security & access, then update the plugin.";
  }
  if (status === 429 || codes.includes("RATELIMITED")) {
    const reset = resetOf(response);
    return reset
      ? `Linear is rate limiting this API key until ${reset}. Try again after that.`
      : "Linear is rate limiting these requests. Try again in a moment.";
  }
  if (status === 403 || codes.includes("FORBIDDEN")) {
    return call.needsAdmin
      ? "Linear refused to change the webhook. Only a workspace admin can manage webhooks, so the API key must belong to an admin and have the Admin permission."
      : `Linear refused the request${detail ? `: ${detail}` : ""}. Check the permissions and the team access of the API key.`;
  }
  if (isMissing(response)) {
    return `Linear could not find ${call.missing ?? "that resource"}. Check the ID and that the API key can reach its team.`;
  }
  return detail
    ? `Linear rejected the request: ${detail}`
    : `Linear rejected the request with status ${status}.`;
}

export async function callLinear(call: LinearCall): Promise<JsonRecord> {
  const response = await call.http.request({
    method: "POST",
    url: apiUrl,
    headers: authorizationOf(call.values),
    json: { query: call.query, variables: call.variables ?? {} },
    failOnErrorStatus: false,
  });
  const failed = response.status >= 400 || problemsOf(response.body).length > 0;
  if (failed && call.allowMissing && isMissing(response)) return {};
  if (failed) throw new Error(failureOf(response, call));
  const data = isRecord(response.body) ? recordOf(response.body.data) : null;
  if (!data) throw new Error("Linear sent an answer without data.");
  return data;
}

export function connectionOf(value: JsonValue | undefined): Connection {
  const connection = recordOf(value);
  const pageInfo = recordOf(connection?.pageInfo);
  return {
    nodes: listOf(connection?.nodes),
    hasNextPage: pageInfo?.hasNextPage === true,
    endCursor: stringOf(pageInfo?.endCursor),
  };
}

// The query must take $first and $after and select nodes and pageInfo { hasNextPage endCursor }
// on the connection that pick returns.
export async function listNodes(
  call: LinearCall & { max: number; pick: (data: JsonRecord) => JsonValue | undefined },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let after: string | null = null;
  for (;;) {
    const first = Math.min(pageSize, call.max - items.length);
    const data = await callLinear({ ...call, variables: { ...call.variables, first, after } });
    const page = connectionOf(call.pick(data));
    items.push(...page.nodes);
    const isDone =
      items.length >= call.max || !page.hasNextPage || !page.endCursor || page.nodes.length === 0;
    if (isDone) return { items: items.slice(0, call.max), hasMore: page.hasNextPage };
    after = page.endCursor;
  }
}
