import { useAsyncData, useHead, useRoute } from "@hamur/adapter-react";

import { RunReplay } from "#app/components/editor/run-replay";
import { useLoaded } from "#app/hooks/use-loaded";
import { getRun } from "#server";

export default function RunRoute() {
  const runId = String(useRoute().params.runId);
  const data = useLoaded(useAsyncData(getRun, () => ({ runId })));
  useHead({ title: `Run · ${data.workflowName} · Chainos` });

  return <RunReplay key={data.run.id} data={data} />;
}
