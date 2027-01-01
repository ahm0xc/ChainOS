import { createFileRoute } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { AppSidebar } from "~/components/app/app-sidebar";
import { AssistantPanel } from "~/components/assistant/assistant-panel";
import { useAssistant } from "~/components/assistant/assistant-provider";
import { EditorSkeleton } from "~/components/editor/editor-skeleton";
import { WorkflowEditor } from "~/components/editor/workflow-editor";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";
import { listProjects } from "~/lib/projects/functions";
import { getWorkflow } from "~/lib/workflows/functions";

type EditorSearch = { connectedInstall?: string; oauthError?: string; setup?: boolean };

export const Route = createFileRoute("/(app)/p/$projectSlug/$workflowId/")({
  validateSearch: (search: Record<string, unknown>): EditorSearch => ({
    connectedInstall:
      typeof search.connectedInstall === "string" ? search.connectedInstall : undefined,
    oauthError: typeof search.oauthError === "string" ? search.oauthError : undefined,
    setup: search.setup === true ? true : undefined,
  }),
  loader: async ({ params }) => {
    const [workflow, projects] = await Promise.all([
      getWorkflow({ data: { workflowId: params.workflowId } }),
      listProjects(),
    ]);
    return { workflow, projects };
  },
  gcTime: 0,
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.workflow.name ?? "Workflow"} · Chainos` }],
  }),
  component: WorkflowEditorRoute,
  pendingComponent: WorkflowEditorPending,
});

function EditorShell({
  projects,
  children,
}: {
  projects: ComponentProps<typeof AppSidebar>["projects"];
  children: ReactNode;
}) {
  const { user, accounts } = Route.useRouteContext();

  return (
    <SidebarProvider defaultOpen={false} className="h-svh min-h-0 overflow-hidden">
      <AppSidebar user={user} accounts={accounts} projects={projects} collapsible="icon" />
      <SidebarInset className="min-h-0 min-w-0">{children}</SidebarInset>
      <AssistantPanel />
    </SidebarProvider>
  );
}

function WorkflowEditorRoute() {
  const { workflow, projects } = Route.useLoaderData();
  const search = Route.useSearch();
  const { revision } = useAssistant();

  return (
    <EditorShell projects={projects}>
      <WorkflowEditor
        key={`${workflow.id}:${revision}`}
        workflow={workflow}
        connectedInstall={search.connectedInstall}
        oauthError={search.oauthError}
        setup={search.setup}
      />
    </EditorShell>
  );
}

function WorkflowEditorPending() {
  const { projectSlug } = Route.useParams();

  return (
    <EditorShell projects={[]}>
      <EditorSkeleton projectSlug={projectSlug} />
    </EditorShell>
  );
}
