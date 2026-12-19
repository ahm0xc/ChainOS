import { createFileRoute } from "@tanstack/react-router";

import { handleResumeWebhook } from "~/lib/runner/resume";

function handle({ request, params }: { request: Request; params: { token: string } }) {
  return handleResumeWebhook(request, params.token);
}

export const Route = createFileRoute("/api/resume/$token")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
      PUT: handle,
      PATCH: handle,
      DELETE: handle,
    },
  },
});
