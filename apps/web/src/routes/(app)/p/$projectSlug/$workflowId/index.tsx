import { createFileRoute } from '@tanstack/react-router'

import { WorkflowEditor } from '~/components/editor/workflow-editor'
import { getWorkflow } from '~/lib/workflows/functions'

export const Route = createFileRoute('/(app)/p/$projectSlug/$workflowId/')({
  loader: ({ params }) => getWorkflow({ data: { workflowId: params.workflowId } }),
  gcTime: 0,
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.name ?? 'Workflow'} · Chainos` }],
  }),
  component: WorkflowEditorRoute,
})

function WorkflowEditorRoute() {
  const workflow = Route.useLoaderData()

  return (
    <WorkflowEditor
      key={`${workflow.id}:${workflow.draftRevision}`}
      workflow={workflow}
    />
  )
}
