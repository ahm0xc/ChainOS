import type { NodeType } from '@repo/engine/graph'
import { createContext, useContext } from 'react'

import type { NodeRunStatus } from './run-state'

export type AddNodeSource = { nodeId: string; handleId: string }

export type CanvasContextValue = {
  readOnly: boolean
  dimIdle: boolean
  statuses: Map<string, NodeRunStatus>
  hasManualTrigger: boolean
  onAddNode: (type: NodeType, from?: AddNodeSource) => void
}

export const CanvasContext = createContext<CanvasContextValue>({
  readOnly: true,
  dimIdle: false,
  statuses: new Map(),
  hasManualTrigger: false,
  onAddNode: () => {},
})

export function useCanvas() {
  return useContext(CanvasContext)
}
