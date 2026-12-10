import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/(app)/app/workflows')({
  component: Workflows,
})

function Workflows() {
  return (
    <div className="p-8 text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
      Workflows
    </div>
  )
}
