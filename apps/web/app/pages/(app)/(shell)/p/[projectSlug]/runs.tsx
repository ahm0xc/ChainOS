import { useAsyncData, useRoute, useRouter } from "@hamur/adapter-react";
import { PlayIcon } from "@phosphor-icons/react";

import { PageBody } from "#app/components/app/page";
import { RunStatusFilter, RunWorkflowFilter } from "#app/components/app/run-filters";
import { parseRunStatus } from "#app/components/app/run-status";
import { PagedRunsTable } from "#app/components/app/runs-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#app/components/ui/empty";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "#app/components/ui/tray";
import { useLoaded } from "#app/hooks/use-loaded";
import { listRuns, listWorkflows } from "#server";

type RunsSearch = { status?: string; workflow?: string };

function searchOf(search: RunsSearch) {
  const query = new URLSearchParams();
  if (search.status) query.set("status", search.status);
  if (search.workflow) query.set("workflow", search.workflow);
  const text = query.toString();
  return text ? `?${text}` : "";
}

export default function ProjectRuns() {
  const route = useRoute();
  const router = useRouter();
  const projectSlug = String(route.params.projectSlug);
  const search = {
    status: parseRunStatus(route.query.status),
    workflow:
      typeof route.query.workflow === "string" && route.query.workflow
        ? route.query.workflow
        : undefined,
  };
  const firstPage = useLoaded(
    useAsyncData(listRuns, () => ({
      projectSlug,
      workflowId: search.workflow,
      status: search.status,
    })),
  );
  const workflows = useLoaded(useAsyncData(listWorkflows, () => ({ projectSlug }))).map(
    (workflow) => ({ id: workflow.id, name: workflow.name }),
  );
  const navigate = (next: RunsSearch) =>
    void router.navigate(`/p/${projectSlug}/runs${searchOf(next)}`);
  const filtered = Boolean(search.status || search.workflow);

  return (
    <PageBody>
      <Tray>
        <TrayHeader>
          <PlayIcon weight="fill" />
          <TrayTitle>Runs</TrayTitle>
          <TrayDescription>Newest first.</TrayDescription>
          <RunWorkflowFilter
            workflows={workflows}
            value={search.workflow}
            onChange={(workflow) => navigate({ status: search.status, workflow })}
          />
          <RunStatusFilter
            value={search.status}
            onChange={(status) => navigate({ status, workflow: search.workflow })}
          />
        </TrayHeader>
        <TrayPanel>
          {firstPage.runs.length > 0 ? (
            <PagedRunsTable
              firstPage={firstPage}
              filters={{
                projectSlug,
                workflowId: search.workflow,
                status: search.status,
              }}
            />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <PlayIcon weight="fill" />
                </EmptyMedia>
                <EmptyTitle>{filtered ? "No runs match these filters" : "No runs yet"}</EmptyTitle>
                <EmptyDescription>
                  {filtered
                    ? "Change the workflow or status filter to see more runs."
                    : "Runs show up here as soon as a workflow in this project is started by hand or by a webhook."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </TrayPanel>
      </Tray>
    </PageBody>
  );
}
