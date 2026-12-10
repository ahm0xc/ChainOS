import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/(app)/app/projects')({
  component: Projects,
})

function Projects() {
  return (
    <div className="p-8 text-[16px]/6 font-medium tracking-[-0.015em] text-fg-primary">
      Projects
    </div>
  )
}
