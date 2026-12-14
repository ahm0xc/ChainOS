import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { defineHandler } from "hamur/server";

import { auth } from "../auth/index";
import { corsHeaders, withCors } from "../mcp/handler";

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

export const wellKnownRoute = defineHandler({
  route: "/.well-known/**:path",
  method: "GET",
  raw: true,
  handler: (_, { event }) => wellKnown(event.request),
});

export const wellKnownPreflight = defineHandler({
  route: "/.well-known/**:path",
  method: "OPTIONS",
  raw: true,
  handler: () => new Response(null, { status: 204, headers: corsHeaders }),
});
