import { createFileRoute } from "@tanstack/react-router";

import { handleApiRequest } from "~/lib/api/handler";

function handle({ request }: { request: Request }) {
  return handleApiRequest(request);
}

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: { GET: handle, POST: handle, PATCH: handle, PUT: handle, DELETE: handle },
  },
});
