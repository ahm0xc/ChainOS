import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { createFileRoute } from "@tanstack/react-router";

import { auth } from "~/lib/auth";
import { corsHeaders, withCors } from "~/lib/mcp/handler";

const authServerMetadata = oauthProviderAuthServerMetadata(auth, { headers: corsHeaders });
const openIdMetadata = oauthProviderOpenIdConfigMetadata(auth, { headers: corsHeaders });

async function wellKnown(request: Request) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/.well-known/oauth-authorization-server")) {
    return authServerMetadata(request);
  }
  if (pathname.startsWith("/.well-known/openid-configuration")) {
    return openIdMetadata(request);
  }
  if (pathname.startsWith("/.well-known/oauth-protected-resource")) {
    return withCors(await auth.handler(request));
  }
  return new Response("Not found", { status: 404 });
}

export const Route = createFileRoute("/.well-known/$")({
  server: {
    handlers: {
      GET: ({ request }) => wellKnown(request),
      OPTIONS: () => new Response(null, { status: 204, headers: corsHeaders }),
    },
  },
});
