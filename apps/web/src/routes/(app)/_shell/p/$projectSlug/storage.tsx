import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router'
import { DatabaseIcon, TrashIcon } from '@phosphor-icons/react'

import { ConfirmDialog } from '~/components/app/confirm-dialog'
import { notifyError, notifySuccess } from '~/components/app/notify'
import { PageBody } from '~/components/app/page'
import { TimeAgo } from '~/components/app/time-ago'
import { Button } from '~/components/ui/button'
import {
  Tray,
  TrayDescription,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from '~/components/ui/tray'
import { getProject } from '~/lib/projects/functions'
import {
  deleteStorageEntry,
  listStorageEntries,
} from '~/lib/storage/functions'

const projectRoute = getRouteApi('/(app)/_shell/p/$projectSlug')

export const Route = createFileRoute('/(app)/_shell/p/$projectSlug/storage')({
  loader: async ({ params }) => {
    const project = await getProject({ data: { slug: params.projectSlug } })
    const entries = await listStorageEntries({ data: { projectId: project.id } })
    return { entries }
  },
  component: ProjectStorage,
})

type Project = { id: string; name: string; slug: string }

function Storage({
  project,
  entries,
}: {
  project: Project
  entries: Awaited<ReturnType<typeof listStorageEntries>>
}) {
  const router = useRouter()

  async function remove(key: string) {
    try {
      await deleteStorageEntry({ data: { projectId: project.id, key } })
      await router.invalidate()
      notifySuccess(`Deleted ${key}`)
    } catch (error) {
      notifyError('Couldn’t delete the stored value', error)
    }
  }

  return (
    <Tray>
      <TrayHeader>
        <DatabaseIcon weight="fill" />
        <TrayTitle>Storage</TrayTitle>
        <TrayDescription>
          Values the Storage node keeps between runs.
        </TrayDescription>
      </TrayHeader>
      <TrayPanel>
        {entries.length === 0 && (
          <TrayRow className="text-[13px]/5 tracking-[-0.005em] text-fg-tertiary">
            Nothing stored yet. Add a Storage node to a workflow to keep a
            value such as a counter or the last id you processed.
          </TrayRow>
        )}
        {entries.map((entry) => (
          <TrayRow key={entry.key} className="flex-row items-center gap-3 py-3">
            <div className="flex min-w-0 grow flex-col">
              <span className="truncate font-mono text-[12.5px]/5 text-fg-primary">
                {entry.key}
              </span>
              <span className="truncate font-mono text-[12px]/[18px] text-fg-tertiary">
                {entry.preview}
              </span>
            </div>
            <span className="shrink-0 text-[12.5px]/[18px] text-fg-tertiary max-sm:hidden">
              <TimeAgo timestamp={entry.updatedAt} />
            </span>
            <ConfirmDialog
              trigger={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${entry.key}`}
                >
                  <TrashIcon />
                </Button>
              }
              title={`Delete ${entry.key}?`}
              description="Workflows that read this key get an empty value until something sets it again."
              confirmLabel="Delete value"
              cancelLabel="Keep value"
              onConfirm={() => remove(entry.key)}
            />
          </TrayRow>
        ))}
      </TrayPanel>
    </Tray>
  )
}

function ProjectStorage() {
  const { entries } = Route.useLoaderData()
  const project = projectRoute.useLoaderData()

  return (
    <PageBody>
      <Storage project={project} entries={entries} />
    </PageBody>
  )
}
