import { createFileRoute } from "@tanstack/react-router";

import { AssistantPanel } from "~/components/assistant/assistant-panel";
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

  return (
    <div className="bg-surface-main flex h-svh">
      <div className="min-w-0 flex-1">
        <RunReplay key={data.run.id} data={data} />
      </div>
      <AssistantPanel variant="flush" />
    </div>
  );
}

function RunPending() {
  const { projectSlug, workflowId } = Route.useParams();

  return <RunReplaySkeleton projectSlug={projectSlug} workflowId={workflowId} />;
}
