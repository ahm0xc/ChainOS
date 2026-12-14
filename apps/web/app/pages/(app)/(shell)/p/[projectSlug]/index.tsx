import { useAsyncData } from "@hamur/adapter-react";
import { GraphIcon } from "@phosphor-icons/react";

import { NewWorkflowButton } from "#app/components/app/new-workflow-button";
import { PageBody } from "#app/components/app/page";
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
import { useProject } from "#app/hooks/use-project";
import { listWorkflows } from "#server";

export default function ProjectWorkflows() {
  const project = useProject();
  const workflows = useLoaded(useAsyncData(listWorkflows, () => ({ projectSlug: project.slug })));

  return (
    <PageBody>
      <Tray>
        <TrayHeader>
          <GraphIcon weight="fill" />
          <TrayTitle>Workflows</TrayTitle>
          <TrayDescription>
            {workflows.length === 1
              ? "1 workflow in this project"
              : `${workflows.length} workflows in this project`}
          </TrayDescription>
          <NewWorkflowButton project={project} size="sm" />
        </TrayHeader>
        <TrayPanel>
          {workflows.length > 0 ? (
            <WorkflowsTable workflows={workflows} />
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <GraphIcon weight="fill" />
                </EmptyMedia>
                <EmptyTitle>No workflows in {project.name} yet</EmptyTitle>
                <EmptyDescription>
                  Create one with New workflow, then add a trigger to start it.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </TrayPanel>
      </Tray>
    </PageBody>
  );
}
