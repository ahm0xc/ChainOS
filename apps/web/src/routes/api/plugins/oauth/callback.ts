import { createFileRoute } from "@tanstack/react-router";

import { finishPluginOAuth } from "~/lib/plugins/oauth";

export const Route = createFileRoute("/api/plugins/oauth/callback")({
  server: {
    handlers: {
      GET: ({ request }) => finishPluginOAuth(request),
    },
  },
});
