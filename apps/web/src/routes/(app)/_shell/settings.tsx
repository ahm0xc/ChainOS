import { createFileRoute, useRouter } from '@tanstack/react-router'
import { GearSixIcon } from '@phosphor-icons/react'
import { useTransition } from 'react'
import type { FormEvent } from 'react'

import { ActivityCard } from '~/components/app/mcp-cards'
import { notifyError, notifySuccess } from '~/components/app/notify'
import { PageBody, PageHeader } from '~/components/app/page'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import {
  Tray,
  TrayDescription,
  TrayFooter,
  TrayHeader,
  TrayPanel,
  TrayRow,
  TrayTitle,
} from '~/components/ui/tray'
import { getMcpActivity } from '~/lib/mcp/functions'
import { getSettings, updateSettings } from '~/lib/settings/functions'
import { settingLimits } from '~/lib/settings/limits'
import type { SettingName } from '~/lib/settings/limits'

export const Route = createFileRoute('/(app)/_shell/settings')({
  loader: async () => {
    const [settings, activity] = await Promise.all([getSettings(), getMcpActivity()])
    return { settings, activity }
  },
  component: Settings,
})

const fields: { name: SettingName; label: string; help: string; unit: string }[] = [
  {
    name: 'runRetentionDays',
    label: 'Keep runs for',
    help: 'Runs older than this are deleted, along with their step data.',
    unit: 'days',
  },
  {
    name: 'maxRunsPerWorkflow',
    label: 'Runs kept per workflow',
    help: 'When a workflow has more than this, its oldest runs are deleted first.',
    unit: 'runs',
  },
  {
    name: 'stepPayloadLimitKb',
    label: 'Step data size',
    help: 'Input and output stored for one step. Anything larger is cut off in the run view; the run itself still uses the full data.',
    unit: 'KB',
  },
  {
    name: 'trashRetentionDays',
    label: 'Empty the trash after',
    help: 'Projects and workflows in the trash are deleted for good after this long.',
    unit: 'days',
  },
]

function Settings() {
  const { settings, activity } = Route.useLoaderData()
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const next = { ...settings }
    for (const field of fields) {
      const value = Number(formData.get(field.name))
      const { min, max } = settingLimits[field.name]
      if (!Number.isInteger(value) || value < min || value > max) {
        notifyError(
          `${field.label} is out of range`,
          new Error(`Enter a whole number from ${min} to ${max}.`),
        )
        return
      }
      next[field.name] = value
    }
    startTransition(async () => {
      try {
        await updateSettings({ data: next })
        await router.invalidate()
        notifySuccess('Settings saved', 'They apply to every workflow from now on.')
      } catch (error) {
        notifyError('Couldn’t save your settings', error)
      }
    })
  }

  return (
    <>
      <PageHeader title="Settings" className="max-w-[720px]" />
      <PageBody className="max-w-[720px]">
        <Tray>
          <TrayHeader>
            <GearSixIcon weight="fill" />
            <TrayTitle>Run history</TrayTitle>
            <TrayDescription>
              These apply to all your workflows, in every project.
            </TrayDescription>
          </TrayHeader>
          <TrayPanel>
            <form onSubmit={save} className="flex flex-col" noValidate>
              {fields.map((field) => {
                const { min, max } = settingLimits[field.name]
                return (
                  <TrayRow
                    key={field.name}
                    className="flex-row items-center gap-4"
                  >
                    <div className="flex min-w-0 grow flex-col gap-0.5">
                      <Label htmlFor={`setting-${field.name}`}>
                        {field.label}
                      </Label>
                      <span
                        id={`setting-${field.name}-help`}
                        className="text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary"
                      >
                        {field.help} From {min} to {max}.
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Input
                        id={`setting-${field.name}`}
                        name={field.name}
                        type="number"
                        inputMode="numeric"
                        min={min}
                        max={max}
                        step={1}
                        defaultValue={settings[field.name]}
                        aria-describedby={`setting-${field.name}-help`}
                        className="w-24 text-right tabular-nums"
                      />
                      <span className="w-8 text-[13px]/5 text-fg-tertiary">
                        {field.unit}
                      </span>
                    </div>
                  </TrayRow>
                )
              })}
              <TrayFooter>
                <Button type="submit" disabled={pending}>
                  Save
                </Button>
              </TrayFooter>
            </form>
          </TrayPanel>
        </Tray>
        <ActivityCard {...activity} />
      </PageBody>
    </>
  )
}
