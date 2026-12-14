import { useAsyncData, useRoute, useRouter } from "@hamur/adapter-react";
import { PlayIcon } from "@phosphor-icons/react";

import { PageBody, PageHeader } from "#app/components/app/page";
import { RunStatusFilter } from "#app/components/app/run-filters";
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
import { listRuns } from "#server";

export default function Runs() {
  const status = parseRunStatus(useRoute().query.status);
  const router = useRouter();
  const firstPage = useLoaded(useAsyncData(listRuns, () => ({ status })));

  return (
    <>
      <PageHeader title="Runs" />
      <PageBody>
        <Tray>
          <TrayHeader>
            <PlayIcon weight="fill" />
            <TrayTitle>All runs</TrayTitle>
            <TrayDescription>Newest first, across every project.</TrayDescription>
            <RunStatusFilter
              value={status}
              onChange={(next) => void router.navigate(next ? `/runs?status=${next}` : "/runs")}
            />
          </TrayHeader>
          <TrayPanel>
            {firstPage.runs.length > 0 ? (
              <PagedRunsTable firstPage={firstPage} filters={{ status }} showProject />
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PlayIcon weight="fill" />
                  </EmptyMedia>
                  <EmptyTitle>{status ? "No runs with this status" : "No runs yet"}</EmptyTitle>
                  <EmptyDescription>
                    {status
                      ? "Choose another status, or All statuses to see every run."
                      : "Runs show up here as soon as a workflow is started by hand or by a webhook."}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </TrayPanel>
        </Tray>
      </PageBody>
    </>
  );
}
