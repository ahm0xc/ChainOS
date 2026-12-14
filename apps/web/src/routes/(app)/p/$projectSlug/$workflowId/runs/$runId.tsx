import { createFileRoute } from "@tanstack/react-router";

import { RunReplaySkeleton } from "~/components/editor/editor-skeleton";
import { RunReplay } from "~/components/editor/run-replay";
import { getRun } from "~/lib/runs/functions";

export const Route = createFileRoute("/(app)/p/$projectSlug/$workflowId/runs/$runId")({
  loader: ({ params }) => getRun({ data: { runId: params.runId } }),
  gcTime: 0,
  head: ({ loaderData }) => ({
    meta: [{ title: `Run · ${loaderData?.workflowName ?? "Workflow"} · Chainos` }],
  }),
  component: RunRoute,
  pendingComponent: RunPending,
});

function RunRoute() {
  const data = Route.useLoaderData();

  return <RunReplay key={data.run.id} data={data} />;
}

function RunPending() {
  const { projectSlug, workflowId } = Route.useParams();

  return <RunReplaySkeleton projectSlug={projectSlug} workflowId={workflowId} />;
}
