import { createFileRoute } from "@tanstack/react-router";

import { auth } from "~/lib/auth";
import { checkForUpdate } from "~/lib/updates/latest-release";

async function handle({ request }: { request: Request }) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return Response.json({ error: "Sign in to check for updates." }, { status: 401 });
  try {
    return Response.json(
      { update: await checkForUpdate() },
      { headers: { "Cache-Control": "private, max-age=3600" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ error: `Could not check for updates. ${message}` }, { status: 502 });
  }
}

export const Route = createFileRoute("/api/updates/check")({
  server: {
    handlers: {
      GET: handle,
    },
  },
});
