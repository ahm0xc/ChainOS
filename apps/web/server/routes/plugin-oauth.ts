import { defineHandler } from "hamur/server";

import { finishPluginOAuth } from "../plugins/oauth";

export const pluginOAuthCallback = defineHandler({
  route: "/api/plugins/oauth/callback",
  method: "GET",
  raw: true,
  handler: (_, { event }) => finishPluginOAuth(event.request),
});
