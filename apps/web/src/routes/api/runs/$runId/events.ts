import { createFileRoute } from "@tanstack/react-router";
import { and, eq } from "drizzle-orm";

import { auth } from "~/lib/auth";
import { db } from "~/lib/db";
import { project, run, runStep } from "~/lib/db/schema";
import { runningNodeIdsOf, subscribeToRun } from "~/lib/runner/events";
import { flushSteps } from "~/lib/runner/step-recorder";
import { isFinished } from "~/lib/runs/types";
import type { RunEvent } from "~/lib/runs/types";
import { runViewColumns, toRunView, toStepView } from "~/lib/runs/views";

const keepAliveMs = 20_000;

function ownedRun(runId: string, userId: string) {
  return and(eq(run.id, runId), eq(project.ownerId, userId));
}

async function isOwnedRun(runId: string, userId: string) {
  const [found] = await db
    .select({ id: run.id })
    .from(run)
    .innerJoin(project, eq(project.id, run.projectId))
    .where(ownedRun(runId, userId));
  return Boolean(found);
}

async function loadRun(runId: string, userId: string) {
  const [found] = await db
    .select(runViewColumns)
    .from(run)
    .innerJoin(project, eq(project.id, run.projectId))
    .where(ownedRun(runId, userId));
  return found ?? null;
}

async function streamRun({ request, params }: { request: Request; params: { runId: string } }) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return new Response("Sign in to watch this run.", { status: 401 });
  if (!(await isOwnedRun(params.runId, session.user.id))) {
    return new Response("Run not found.", { status: 404 });
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const buffered: RunEvent[] = [];
      let live = false;

      function send(event: RunEvent) {
        if (closed) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        if (event.type === "finished") close();
      }

      function close() {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          controller.close();
        } catch {
          return;
        }
      }

      // Subscribe before reading the database so nothing that happens during the read is lost.
      const unsubscribe = subscribeToRun(params.runId, (event) => {
        if (live) send(event);
        else buffered.push(event);
      });
      const keepAlive = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(": keep-alive\n\n"));
      }, keepAliveMs);
      cleanup = () => {
        unsubscribe();
        clearInterval(keepAlive);
        request.signal.removeEventListener("abort", close);
      };
      request.signal.addEventListener("abort", close);

      const current = await loadRun(params.runId, session.user.id);
      if (!current) return close();
      await flushSteps(current.id);
      const steps = await db
        .select()
        .from(runStep)
        .where(eq(runStep.runId, current.id))
        .orderBy(runStep.seq);
      const view = toRunView(current);
      send({
        type: "snapshot",
        run: view,
        steps: steps.map(toStepView),
        runningNodeIds: runningNodeIdsOf(current.id),
      });
      if (isFinished(current.status)) return send({ type: "finished", run: view });

      const known = new Set(steps.map((step) => step.id));
      for (const event of buffered) {
        if (event.type === "running") continue;
        if (event.type === "step" && known.has(event.step.id)) continue;
        send(event);
      }
      live = true;
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export const Route = createFileRoute("/api/runs/$runId/events")({
  server: {
    handlers: {
      GET: streamRun,
    },
  },
});
