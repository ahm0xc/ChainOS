import type { NodeType } from '@repo/engine/graph'
import type { NodeCategory } from '@repo/engine/plugins'
import { nodeDefinitions, plugins } from '@repo/engine/registry'
import { useState } from 'react'
import type { ReactElement } from 'react'

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '~/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover'
import { isNodeAvailable } from '~/lib/plugins/availability'
import type { InstalledKind } from '~/lib/plugins/availability'

import { iconOf } from './node-icons'

const categories: { id: NodeCategory; heading: string }[] = [
  { id: 'trigger', heading: 'Triggers' },
  { id: 'action', heading: 'Actions' },
  { id: 'logic', heading: 'Logic' },
  { id: 'data', heading: 'Data' },
]

function matchNode(label: string, search: string, keywords?: string[]) {
  const query = search.trim().toLowerCase()
  if (label.toLowerCase().startsWith(query)) return 1
  if (label.toLowerCase().includes(query)) return 0.8
  return keywords?.some((keyword) => keyword.toLowerCase().includes(query)) ? 0.4 : 0
}

export function AddNodeMenu({
  trigger,
  onPick,
  includeTriggers,
  hasManualTrigger,
  installedPlugins,
  side = 'bottom',
  align = 'start',
}: {
  trigger: ReactElement
  onPick: (type: NodeType) => void
  includeTriggers: boolean
  hasManualTrigger: boolean
  installedPlugins: InstalledKind[]
  side?: 'bottom' | 'right'
  align?: 'start' | 'center'
}) {
  const [open, setOpen] = useState(false)
  const available = nodeDefinitions.filter(
    (definition) =>
      (includeTriggers || !definition.isTrigger) &&
      isNodeAvailable(definition.type, installedPlugins),
  )
  const coreGroups = categories.map((category) => ({
    id: category.id,
    heading: category.heading,
    items: available.filter(
      (definition) => definition.plugin.isCore && definition.category === category.id,
    ),
  }))
  const pluginGroups = plugins
    .filter((plugin) => !plugin.isCore)
    .map((plugin) => ({
      id: plugin.id,
      heading: plugin.name,
      items: available.filter((definition) => definition.plugin.id === plugin.id),
    }))
  const groups = [...coreGroups, ...pluginGroups].filter((group) => group.items.length > 0)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent side={side} align={align} className="w-72 gap-0 p-0">
        <Command filter={matchNode}>
          <CommandInput placeholder="Search nodes" />
          <CommandList>
            <CommandEmpty>No node matches that search.</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.id} heading={group.heading}>
                {group.items.map((definition) => {
                  const Icon = iconOf(definition.icon)
                  return (
                    <CommandItem
                      key={definition.type}
                      value={`${definition.label} ${definition.type}`}
                      keywords={[definition.description, group.heading]}
                      disabled={
                        definition.type === 'manual_trigger' && hasManualTrigger
                      }
                      onSelect={() => {
                        setOpen(false)
                        onPick(definition.type)
                      }}
                    >
                      <Icon weight="fill" />
                      <span className="truncate">{definition.label}</span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
