import { createFileRoute } from "@tanstack/react-router";

import { corsHeaders, handleMcpRequest, withCors } from "~/lib/mcp/handler";

function notAllowed() {
  return new Response(null, { status: 405, headers: { ...corsHeaders, Allow: "POST, OPTIONS" } });
}

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      POST: async ({ request }) => withCors(await handleMcpRequest(request)),
      GET: notAllowed,
      DELETE: notAllowed,
      OPTIONS: () => new Response(null, { status: 204, headers: corsHeaders }),
    },
  },
});
