import { PlusIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { ComponentProps } from 'react'

import { NewWorkflowDialog } from '~/components/app/new-workflow-dialog'
import type { ProjectChoice } from '~/components/app/new-workflow-dialog'
import { Button } from '~/components/ui/button'
import { useCreateWorkflow } from '~/hooks/use-create-workflow'

export function NewWorkflowButton({
  project,
  projects = [],
  variant = 'default',
  size = 'default',
}: {
  project?: ProjectChoice
  projects?: ProjectChoice[]
  variant?: ComponentProps<typeof Button>['variant']
  size?: ComponentProps<typeof Button>['size']
}) {
  const { pending, create } = useCreateWorkflow()
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        variant={variant}
        size={size}
        disabled={pending || (!project && projects.length === 0)}
        onClick={() => {
          if (project) {
            void create(project.id)
            return
          }
          setOpen(true)
        }}
      >
        <PlusIcon data-icon="inline-start" />
        New workflow
      </Button>
      {!project && (
        <NewWorkflowDialog
          projects={projects}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  )
}
