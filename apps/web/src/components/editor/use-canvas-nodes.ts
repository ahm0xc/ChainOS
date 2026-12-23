import type { WorkflowGraph } from "@repo/engine/graph";
import type { OnNodesChange } from "@xyflow/react";
import { useMemo, useState } from "react";

import { isWorkflowNode, toAnnotationNodes, toFlowNodes } from "./graph-model";
import type { AnnotationNode, CanvasNode } from "./graph-model";

function isAnnotationNode(node: CanvasNode): node is AnnotationNode {
  return !isWorkflowNode(node);
}

export function useCanvasNodes(graph: WorkflowGraph) {
  const [nodes, setNodes] = useState(() => toFlowNodes(graph));
  const [annotations, setAnnotations] = useState(() => toAnnotationNodes(graph));
  const canvasNodes = useMemo<CanvasNode[]>(() => [...annotations, ...nodes], [annotations, nodes]);

  const onCanvasNodesChange: OnNodesChange<CanvasNode> = (changes) => {
    setNodes((existing) => changes.applyTo(existing).filter(isWorkflowNode));
    setAnnotations((existing) => changes.applyTo(existing).filter(isAnnotationNode));
  };

  return { nodes, setNodes, annotations, setAnnotations, canvasNodes, onCanvasNodesChange };
}
