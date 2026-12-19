import type { WorkflowGraph } from "@repo/engine/graph";
import { ReactFlowProvider, useEdgesState, useNodesState } from "@xyflow/react";

import { toFlowEdges, toFlowNodes } from "~/components/editor/graph-model";
import type { FlowEdge, FlowNode } from "~/components/editor/graph-model";
import { WorkflowCanvas } from "~/components/editor/workflow-canvas";

function Canvas({ graph }: { graph: WorkflowGraph }) {
  const [nodes, , onNodesChange] = useNodesState<FlowNode>(toFlowNodes(graph));
  const [edges, , onEdgesChange] = useEdgesState<FlowEdge>(toFlowEdges(graph));

  return (
    <WorkflowCanvas
      nodes={nodes}
      edges={edges}
      context={{
        readOnly: true,
        dimIdle: false,
        statuses: new Map(),
        onPickNode: () => {},
      }}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      deletable={false}
    />
  );
}

export function TemplateCanvas({ graph }: { graph: WorkflowGraph }) {
  return (
    <div className="border-edge-card bg-surface-canvas h-[360px] overflow-hidden rounded-[10px] border-[0.5px]">
      <ReactFlowProvider>
        <Canvas graph={graph} />
      </ReactFlowProvider>
    </div>
  );
}
