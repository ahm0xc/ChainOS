import { createFileRoute } from "@tanstack/react-router";

import { publicJson, publicTemplateError } from "~/lib/templates/public-api";
import { allowPublicTemplateRequest, clientIpOf } from "~/lib/templates/public-limit";
import { listDirectoryInput } from "~/lib/templates/schemas";
import { listDirectory } from "~/lib/templates/service";

async function handle({ request }: { request: Request }) {
  if (!allowPublicTemplateRequest(clientIpOf(request))) {
    return publicTemplateError("Too many template requests. Try again in a minute.", 429);
  }
  const url = new URL(request.url);
  const limit = url.searchParams.get("limit");
  const parsed = listDirectoryInput.safeParse({
    category: url.searchParams.get("category") ?? undefined,
    query: url.searchParams.get("query") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: limit === null || limit === "" ? undefined : Number(limit),
  });
  if (!parsed.success) {
    return publicTemplateError("The category, query, cursor or limit is not valid.", 400);
  }
  return publicJson(await listDirectory(parsed.data), {
    cache: "public, max-age=60, stale-while-revalidate=60",
  });
}

export const Route = createFileRoute("/api/templates/")({
  server: {
    handlers: {
      GET: handle,
    },
  },
});
