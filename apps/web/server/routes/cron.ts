import { timingSafeEqual } from "node:crypto";

import { defineHandler } from "hamur/server";

import { sha256 } from "../crypto";
import { env } from "../env";
import { runDueSchedules } from "../runner/scheduler";
import { startRunner } from "../runner/worker";

function isAuthorized(request: Request, secret: string) {
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  return timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(secret)));
}

async function tick(request: Request) {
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
  return Response.json({ started });
}

export const cronTick = defineHandler({
  route: "/api/cron/tick",
  method: "POST",
  raw: true,
  handler: (_, { event }) => tick(event.request),
});

export const cronTickGet = defineHandler({
  route: "/api/cron/tick",
  method: "GET",
  raw: true,
  handler: (_, { event }) => tick(event.request),
});
