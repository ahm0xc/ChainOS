import { timingSafeEqual } from "node:crypto";

import { createFileRoute } from "@tanstack/react-router";

import { env } from "~/env";
import { sha256 } from "~/lib/crypto";
import { runDueSchedules } from "~/lib/runner/scheduler";
import { resumeDueWaits } from "~/lib/runner/waits";
import { startRunner } from "~/lib/runner/worker";

function isAuthorized(request: Request, secret: string) {
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  return timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(secret)));
}

async function handle({ request }: { request: Request }) {
  if (!env.CRON_SECRET) {
    return Response.json({ error: "Set CRON_SECRET to use this endpoint." }, { status: 404 });
  }
  if (!isAuthorized(request, env.CRON_SECRET)) {
    return Response.json({ error: "The cron secret is missing or wrong." }, { status: 401 });
  }
  startRunner();
  let started = 0;
  let more = true;
  while (more) {
    const result = await runDueSchedules();
    started += result.started;
    more = result.more;
  }
  let resumed = 0;
  more = true;
  while (more) {
    const result = await resumeDueWaits();
    resumed += result.resumed;
    more = result.more;
  }
  return Response.json({ started, resumed });
}

export const Route = createFileRoute("/api/cron/tick")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
    },
  },
});
