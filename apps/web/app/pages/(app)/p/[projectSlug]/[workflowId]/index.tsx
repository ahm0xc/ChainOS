import { useAsyncData, useHead, useRoute } from "@hamur/adapter-react";

import { AppSidebar } from "#app/components/app/app-sidebar";
import { WorkflowEditor } from "#app/components/editor/workflow-editor";
import { SidebarInset, SidebarProvider } from "#app/components/ui/sidebar";
import { useLoaded } from "#app/hooks/use-loaded";
import { getSession, getWorkflow, listProjects } from "#server";

export default function WorkflowEditorRoute() {
  const workflowId = String(useRoute().params.workflowId);
  const workflow = useLoaded(useAsyncData(getWorkflow, () => ({ workflowId })));
  const projects = useLoaded(useAsyncData(listProjects));
  const session = useLoaded(useAsyncData(getSession));
  useHead({ title: `${workflow.name} · Chainos` });

  return (
    <SidebarProvider defaultOpen={false} className="h-svh min-h-0 overflow-hidden">
      {session && <AppSidebar user={session.user} projects={projects} collapsible="icon" />}
      <SidebarInset className="h-svh min-h-0 min-w-0 overflow-hidden">
        <WorkflowEditor key={`${workflow.id}:${workflow.draftRevision}`} workflow={workflow} />
      </SidebarInset>
    </SidebarProvider>
  );
}
