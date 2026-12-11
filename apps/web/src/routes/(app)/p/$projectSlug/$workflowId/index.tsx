import { createFileRoute } from '@tanstack/react-router'

import { AppSidebar } from '~/components/app/app-sidebar'
import { WorkflowEditor } from '~/components/editor/workflow-editor'
import { SidebarInset, SidebarProvider } from '~/components/ui/sidebar'
import { listProjects } from '~/lib/projects/functions'
import { getWorkflow } from '~/lib/workflows/functions'

export const Route = createFileRoute('/(app)/p/$projectSlug/$workflowId/')({
  loader: async ({ params }) => {
    const [workflow, projects] = await Promise.all([
      getWorkflow({ data: { workflowId: params.workflowId } }),
      listProjects(),
    ])
    return { workflow, projects }
  },
  gcTime: 0,
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.workflow.name ?? 'Workflow'} · Chainos` }],
  }),
  component: WorkflowEditorRoute,
})

function WorkflowEditorRoute() {
  const { workflow, projects } = Route.useLoaderData()
  const { user } = Route.useRouteContext()

  return (
    <SidebarProvider
      defaultOpen={false}
      className="h-svh min-h-0 overflow-hidden"
    >
      <AppSidebar user={user} projects={projects} collapsible="icon" />
      <SidebarInset className="h-svh min-h-0 min-w-0 overflow-hidden">
        <WorkflowEditor
          key={`${workflow.id}:${workflow.draftRevision}`}
          workflow={workflow}
        />
      </SidebarInset>
    </SidebarProvider>
  )
}
