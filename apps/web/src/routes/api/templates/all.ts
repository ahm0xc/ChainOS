import { createFileRoute } from "@tanstack/react-router";

import { publicJson, publicTemplateError } from "~/lib/templates/public-api";
import { allowPublicTemplateRequest, clientIpOf } from "~/lib/templates/public-limit";
import { listDirectoryIndex } from "~/lib/templates/service";

async function handle({ request }: { request: Request }) {
  if (!allowPublicTemplateRequest(clientIpOf(request))) {
    return publicTemplateError("Too many template requests. Try again in a minute.", 429);
  }
  return publicJson(
    { items: await listDirectoryIndex() },
    { cache: "public, max-age=30, stale-while-revalidate=120", anyOrigin: true },
  );
}

export const Route = createFileRoute("/api/templates/all")({
  server: {
    handlers: {
      GET: handle,
    },
  },
});
