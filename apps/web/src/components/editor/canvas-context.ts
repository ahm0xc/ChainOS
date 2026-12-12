import { createContext, useContext } from "react";

import type { NodeRunStatus } from "./run-state";

export type AddNodeSource = { nodeId: string; handleId: string };

export type CanvasContextValue = {
  readOnly: boolean;
  dimIdle: boolean;
  statuses: Map<string, NodeRunStatus>;
  onPickNode: (from: AddNodeSource) => void;
};

export const CanvasContext = createContext<CanvasContextValue>({
  readOnly: true,
  dimIdle: false,
  statuses: new Map(),
  onPickNode: () => {},
});

export function useCanvas() {
  return useContext(CanvasContext);
}
