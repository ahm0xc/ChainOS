import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";

import { mcpScopes } from "#shared/mcp/scopes.ts";

import { auth, mcpResource } from "../auth/index";
import { hasConsent } from "./connections";
import { buildServer } from "./server";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
};

export function withCors(response: Response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(corsHeaders)) headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const mcpHandler = createMcpHandler((request) => buildServer(request.authInfo), {
  legacy: "stateless",
  onerror: (error) => console.error("MCP request failed", error),
});

function claimText(value: unknown) {
  return typeof value === "string" ? value : "";
}

function revoked() {
  const metadataUrl = new URL("/.well-known/oauth-protected-resource/mcp", mcpResource);
  return Response.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32001, message: "Access to Chainos was revoked. Connect again." },
    },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer error="invalid_token", error_description="access revoked", resource_metadata="${metadataUrl.href}"`,
      },
    },
  );
}

export const handleMcpRequest = requireMcpAuth(
  auth,
  async (request, claims) => {
    const userId = claimText(claims.sub);
    const clientId = claimText(claims.azp) || claimText(claims.client_id);
    if (!userId || !clientId || !(await hasConsent(userId, clientId))) return revoked();
    return mcpHandler.fetch(request, {
      authInfo: {
        token: "",
        clientId,
        scopes: claimText(claims.scope).split(" ").filter(Boolean),
        expiresAt: claims.exp,
        resource: new URL(mcpResource),
        extra: { userId },
      },
    });
  },
  {
    resource: mcpResource,
    requiredScopes: ["chainos:read"],
    challengeScopes: ["offline_access", ...mcpScopes],
  },
);
