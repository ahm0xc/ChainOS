import { defineHandler } from "hamur/server";

import { corsHeaders, handleMcpRequest, withCors } from "../mcp/handler";

function notAllowed() {
  return new Response(null, { status: 405, headers: { ...corsHeaders, Allow: "POST, OPTIONS" } });
}

export const mcpRoute = defineHandler({
  route: "/mcp",
  method: "POST",
  raw: true,
  handler: async (_, { event }) => withCors(await handleMcpRequest(event.request)),
});

export const mcpGet = defineHandler({
  route: "/mcp",
  method: "GET",
  raw: true,
  handler: notAllowed,
});

export const mcpDelete = defineHandler({
  route: "/mcp",
  method: "DELETE",
  raw: true,
  handler: notAllowed,
});

export const mcpPreflight = defineHandler({
  route: "/mcp",
  method: "OPTIONS",
  raw: true,
  handler: () => new Response(null, { status: 204, headers: corsHeaders }),
});
