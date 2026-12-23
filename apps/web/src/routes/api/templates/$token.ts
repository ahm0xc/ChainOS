import { createFileRoute } from "@tanstack/react-router";

import {
  getPublicTemplatePayload,
  publicJson,
  publicTemplateError,
} from "~/lib/templates/public-api";
import { allowPublicTemplateRequest, clientIpOf } from "~/lib/templates/public-limit";

async function handle({ request, params }: { request: Request; params: { token: string } }) {
  if (!allowPublicTemplateRequest(clientIpOf(request))) {
    return publicTemplateError("Too many template requests. Try again in a minute.", 429);
  }
  const payload = await getPublicTemplatePayload(params.token);
  if (!payload) return publicTemplateError("This template is not available.", 404);
  return publicJson(payload, { cache: "no-store" });
}

export const Route = createFileRoute("/api/templates/$token")({
  server: {
    handlers: {
      GET: handle,
    },
  },
});
