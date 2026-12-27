import type { z } from "zod";

import { verifyApiKey } from "~/lib/api-keys/service";
import { mcpScopeDetails } from "~/lib/mcp/scopes";

import type { EndpointDefinition } from "./define-endpoint";
import { endpoints } from "./endpoints";
import { apiError, errorResponse, invalidInput } from "./errors";
import { openApiDocument } from "./openapi";

export const apiBasePath = "/api/v1";

const routes = endpoints.map((endpoint) => ({
  endpoint,
  pattern: new RegExp(`^${endpoint.path.replace(/\{(\w+)\}/g, "(?<$1>[^/]+)")}$`),
}));

function keyOf(request: Request) {
  const authorization = request.headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) return authorization.slice(7).trim();
  return request.headers.get("x-api-key")?.trim() ?? "";
}

function parsed<Value>(where: string, schema: z.ZodType<Value>, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) throw invalidInput(where, result.error);
  return result.data;
}

async function bodyOf(request: Request) {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw apiError(400, "invalid_request", "The request body is not valid JSON.");
  }
}

function matchOf(method: string, path: string) {
  const onPath = routes.flatMap((route) => {
    const match = route.pattern.exec(path);
    return match ? [{ endpoint: route.endpoint, params: { ...match.groups } }] : [];
  });
  if (onPath.length === 0) {
    throw apiError(404, "not_found", `There is no ${path} in this API.`);
  }
  const found = onPath.find((route) => route.endpoint.method === method);
  if (!found) {
    const allowed = onPath.map((route) => route.endpoint.method).join(", ");
    throw apiError(405, "method_not_allowed", `${path} takes ${allowed}, not ${method}.`, {
      headers: { Allow: allowed },
    });
  }
  return found;
}

function unauthorized(message: string) {
  return apiError(401, "unauthorized", message, { headers: { "WWW-Authenticate": "Bearer" } });
}

async function contextFor(request: Request, endpoint: EndpointDefinition) {
  const key = keyOf(request);
  if (!key) {
    throw unauthorized(
      "Send your API key in the Authorization header, as Bearer followed by the key.",
    );
  }
  const context = await verifyApiKey(key);
  if (!context) {
    throw unauthorized("This API key is not valid. It may be deleted or expired.");
  }
  if (!context.scopes.has(endpoint.scope)) {
    throw apiError(
      403,
      "forbidden",
      `This API key lacks the permission “${mcpScopeDetails[endpoint.scope].title}” (${endpoint.scope}).`,
    );
  }
  return context;
}

function decoded(path: string, params: Record<string, string>) {
  try {
    return Object.fromEntries(
      Object.entries(params).map(([name, value]) => [name, decodeURIComponent(value)]),
    );
  } catch {
    throw apiError(404, "not_found", `There is no ${path} in this API.`);
  }
}

async function respond(request: Request) {
  const url = new URL(request.url);
  const path = url.pathname.slice(apiBasePath.length).replace(/\/+$/, "");
  if (path === "/openapi.json" && request.method === "GET") {
    return Response.json(openApiDocument());
  }
  const { endpoint, params } = matchOf(request.method, path);
  const context = await contextFor(request, endpoint);
  const input = {
    params: endpoint.params ? parsed("path", endpoint.params, decoded(path, params)) : {},
    query: endpoint.query
      ? parsed("query string", endpoint.query, Object.fromEntries(url.searchParams))
      : {},
    body: endpoint.body ? parsed("request body", endpoint.body, await bodyOf(request)) : {},
  };
  const result = await endpoint.run(context, input);
  return Response.json(result, { status: endpoint.status ?? 200 });
}

export async function handleApiRequest(request: Request) {
  try {
    return await respond(request);
  } catch (error) {
    return errorResponse(error);
  }
}
