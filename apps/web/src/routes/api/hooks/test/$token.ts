import { createFileRoute } from "@tanstack/react-router";

import { handleWebhook } from "~/lib/runner/webhook";

function handle({ request, params }: { request: Request; params: { token: string } }) {
  return handleWebhook(request, params.token, "test");
}

export const Route = createFileRoute("/api/hooks/test/$token")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
      PUT: handle,
      PATCH: handle,
      DELETE: handle,
      HEAD: handle,
      OPTIONS: handle,
    },
  },
});
