import { nodeDefinitions } from '@repo/engine/catalog'
import type { NodeCategory } from '@repo/engine/catalog'
import type { NodeType } from '@repo/engine/graph'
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

import { nodeIcons } from './node-icons'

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
  side = 'bottom',
  align = 'start',
}: {
  trigger: ReactElement
  onPick: (type: NodeType) => void
  includeTriggers: boolean
  hasManualTrigger: boolean
  side?: 'bottom' | 'right'
  align?: 'start' | 'center'
}) {
  const [open, setOpen] = useState(false)
  const groups = categories
    .filter((category) => includeTriggers || category.id !== 'trigger')
    .map((category) => ({
      ...category,
      items: nodeDefinitions.filter((definition) => definition.category === category.id),
    }))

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
                  const Icon = nodeIcons[definition.type]
                  return (
                    <CommandItem
                      key={definition.type}
                      value={definition.label}
                      keywords={[definition.description]}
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
