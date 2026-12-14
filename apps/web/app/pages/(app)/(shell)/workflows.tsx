import { useAsyncData } from "@hamur/adapter-react";
import { GraphIcon } from "@phosphor-icons/react";

import { NewWorkflowButton } from "#app/components/app/new-workflow-button";
import { PageBody, PageHeader } from "#app/components/app/page";
import { WorkflowsTable } from "#app/components/app/workflows-table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#app/components/ui/empty";
import { Tray, TrayDescription, TrayHeader, TrayPanel, TrayTitle } from "#app/components/ui/tray";
import { useLoaded } from "#app/hooks/use-loaded";
import { listProjects, listWorkflows } from "#server";

export default function Workflows() {
  const workflows = useLoaded(useAsyncData(listWorkflows, {}));
  const projects = useLoaded(useAsyncData(listProjects));

  return (
    <>
      <PageHeader title="Workflows">
        <NewWorkflowButton projects={projects} />
      </PageHeader>
      <PageBody>
        <Tray>
          <TrayHeader>
            <GraphIcon weight="fill" />
            <TrayTitle>All workflows</TrayTitle>
            <TrayDescription>
              {workflows.length} across {projects.length}{" "}
              {projects.length === 1 ? "project" : "projects"}
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            {workflows.length > 0 ? (
              <WorkflowsTable workflows={workflows} showProject />
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <GraphIcon weight="fill" />
                  </EmptyMedia>
                  <EmptyTitle>No workflows yet</EmptyTitle>
                  <EmptyDescription>
                    Create one with New workflow, then add a trigger to start it.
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
