import { defaultHandle, renameKeyReferences } from "@repo/engine/graph";
import type {
  AnnotationColor,
  ErrorMode,
  GraphAnnotation,
  JsonValue,
  NodeRetry,
  NodeType,
  WorkflowGraph,
} from "@repo/engine/graph";
import { defaultConfigOf, inputHandlesOf, isTriggerType, nodeOf } from "@repo/engine/registry";
import { hasCycle } from "@repo/engine/validate";
import type { Connection, Edge, Node } from "@xyflow/react";

import { randomToken } from "~/lib/id";
import {
  nodeHeight,
  nodeWidth,
  noteSize,
  sectionSize,
  videoSize,
} from "~/lib/workflows/annotations";
import type { Rect } from "~/lib/workflows/annotations";
import { edgeIdOf, uniqueKey } from "~/lib/workflows/graph-ids";

export type FlowNodeData = {
  nodeType: NodeType;
  key: string;
  config: Record<string, JsonValue>;
  onError: ErrorMode;
  retry?: NodeRetry;
  timeoutMs?: number;
  needsApproval?: boolean;
};

export type FlowNode = Node<FlowNodeData, "workflow">;
export type NoteFlowNode = Node<{ text: string; color: AnnotationColor }, "note">;
export type SectionFlowNode = Node<{ title: string; color: AnnotationColor }, "section">;
export type VideoFlowNode = Node<{ url: string; color: AnnotationColor }, "video">;
export type AnnotationNode = NoteFlowNode | SectionFlowNode | VideoFlowNode;
export type CanvasNode = FlowNode | AnnotationNode;
export type FlowEdge = Edge;

export const sectionHandleClass = "section-handle";

// Selecting a node adds 1000 to its z-index. These stay apart by more than that, so selected
// sections remain under notes and selected notes remain under workflow nodes.
const sectionZIndex = -4000;
const noteZIndex = -2000;
const sectionStyle = { pointerEvents: "none" } as const;

export function isWorkflowNode(node: CanvasNode): node is FlowNode {
  return node.type === "workflow";
}

export function rectOfNode(node: CanvasNode): Rect {
  const fallback = { note: noteSize, section: sectionSize, video: videoSize, workflow: undefined }[
    node.type
  ];
  return {
    x: node.position.x,
    y: node.position.y,
    width: node.width ?? node.measured?.width ?? fallback?.width ?? nodeWidth,
    height: node.height ?? node.measured?.height ?? fallback?.height ?? nodeHeight,
  };
}

function annotationNodeOf(annotation: GraphAnnotation): AnnotationNode {
  const frame = {
    id: annotation.id,
    position: { x: annotation.position.x, y: annotation.position.y },
    width: annotation.size.width,
    height: annotation.size.height,
  };
  if (annotation.kind === "video") {
    return {
      ...frame,
      type: "video",
      zIndex: noteZIndex,
      data: { url: annotation.url, color: annotation.color },
    };
  }
  if (annotation.kind === "note") {
    return {
      ...frame,
      type: "note",
      zIndex: noteZIndex,
      data: { text: annotation.text, color: annotation.color },
    };
  }
  return {
    ...frame,
    type: "section",
    zIndex: sectionZIndex,
    dragHandle: `.${sectionHandleClass}`,
    style: sectionStyle,
    data: { title: annotation.title, color: annotation.color },
  };
}

export function toAnnotationNodes(graph: WorkflowGraph): AnnotationNode[] {
  return (graph.annotations ?? []).map(annotationNodeOf);
}

function toAnnotations(nodes: AnnotationNode[]): GraphAnnotation[] {
  return nodes.map((node) => {
    const rect = rectOfNode(node);
    const frame = {
      id: node.id,
      position: { x: Math.round(rect.x), y: Math.round(rect.y) },
      size: { width: Math.round(rect.width), height: Math.round(rect.height) },
      color: node.data.color,
    };
    if (node.type === "note") return { ...frame, kind: "note", text: node.data.text };
    if (node.type === "video") return { ...frame, kind: "video", url: node.data.url };
    return { ...frame, kind: "section", title: node.data.title };
  });
}

export function createNoteNode(center: { x: number; y: number }): NoteFlowNode {
  return {
    ...(annotationNodeOf({
      id: randomToken(8),
      kind: "note",
      position: {
        x: Math.round(center.x - noteSize.width / 2),
        y: Math.round(center.y - noteSize.height / 2),
      },
      size: noteSize,
      color: "amber",
      text: "",
    }) as NoteFlowNode),
    selected: true,
  };
}

export function createVideoNode(center: { x: number; y: number }): VideoFlowNode {
  return {
    ...(annotationNodeOf({
      id: randomToken(8),
      kind: "video",
      position: {
        x: Math.round(center.x - videoSize.width / 2),
        y: Math.round(center.y - videoSize.height / 2),
      },
      size: videoSize,
      color: "gray",
      url: "",
    }) as VideoFlowNode),
    selected: true,
  };
}

export function createSectionNode(rect: Rect): SectionFlowNode {
  return {
    ...(annotationNodeOf({
      id: randomToken(8),
      kind: "section",
      position: { x: rect.x, y: rect.y },
      size: { width: rect.width, height: rect.height },
      color: "gray",
      title: "",
    }) as SectionFlowNode),
    selected: true,
  };
}

export function toFlowNodes(graph: WorkflowGraph): FlowNode[] {
  return graph.nodes.map((node) => ({
    id: node.id,
    type: "workflow",
    position: { x: node.position.x, y: node.position.y },
    data: {
      nodeType: node.type,
      key: node.key,
      config: node.config,
      onError: node.onError,
      ...(node.retry ? { retry: node.retry } : {}),
      ...(node.timeoutMs === undefined ? {} : { timeoutMs: node.timeoutMs }),
      ...(node.needsApproval ? { needsApproval: true } : {}),
    },
  }));
}

export function toFlowEdges(graph: WorkflowGraph): FlowEdge[] {
  return graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    sourceHandle: edge.sourceHandle,
    target: edge.target,
    ...(edge.targetHandle === undefined ? {} : { targetHandle: edge.targetHandle }),
  }));
}

export function toGraph(
  nodes: FlowNode[],
  edges: FlowEdge[],
  annotations: AnnotationNode[] = [],
): WorkflowGraph {
  return {
    ...(annotations.length > 0 ? { annotations: toAnnotations(annotations) } : {}),
    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.data.nodeType,
      key: node.data.key,
      position: {
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
      },
      config: node.data.config,
      onError: node.data.onError,
      ...(node.data.retry ? { retry: node.data.retry } : {}),
      ...(node.data.timeoutMs === undefined ? {} : { timeoutMs: node.data.timeoutMs }),
      ...(node.data.needsApproval ? { needsApproval: true } : {}),
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      sourceHandle: edge.sourceHandle ?? defaultHandle,
      target: edge.target,
      ...(edge.targetHandle ? { targetHandle: edge.targetHandle } : {}),
    })),
  };
}

function initialConfigOf(type: NodeType) {
  const config = defaultConfigOf(type);
  if (type !== "schedule_trigger") return config;
  return { ...config, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

export function createFlowNode(
  type: NodeType,
  position: { x: number; y: number },
  nodes: FlowNode[],
): FlowNode {
  return {
    id: randomToken(8),
    type: "workflow",
    position,
    selected: true,
    data: {
      nodeType: type,
      key: uniqueKey(
        nodeOf(type)?.keyPrefix ?? "node",
        new Set(nodes.map((node) => node.data.key)),
      ),
      config: initialConfigOf(type),
      onError: "stop",
    },
  };
}

export function renameNodeKey(nodes: FlowNode[], nodeId: string, nextKey: string): FlowNode[] {
  const previousKey = nodes.find((node) => node.id === nodeId)?.data.key;
  if (!previousKey || previousKey === nextKey) return nodes;
  return nodes.map((node) => ({
    ...node,
    data: {
      ...node.data,
      key: node.id === nodeId ? nextKey : node.data.key,
      config: renameKeyReferences(node.data.config, previousKey, nextKey),
    },
  }));
}

export function inputsOfNode(node: FlowNode) {
  return inputHandlesOf(node.data.nodeType, node.data.config);
}

export function freeInputOf(node: FlowNode, edges: FlowEdge[]) {
  const taken = new Set(
    edges.filter((edge) => edge.target === node.id).map((edge) => edge.targetHandle),
  );
  return inputsOfNode(node).find((input) => !taken.has(input.id))?.id ?? null;
}

// A node with named inputs takes one connection on each. Every other node has a single
// unnamed input that takes any number.
export function edgeForConnection(
  connection: Connection | FlowEdge,
  nodes: FlowNode[],
  edges: FlowEdge[],
): FlowEdge | null {
  if (connection.source === connection.target) return null;
  const target = nodes.find((node) => node.id === connection.target);
  if (!target || isTriggerType(target.data.nodeType)) return null;
  const sourceHandle = connection.sourceHandle ?? defaultHandle;
  const inputs = inputsOfNode(target);
  const targetHandle = inputs.length > 0 ? connection.targetHandle : null;
  if (inputs.length > 0) {
    if (!inputs.some((input) => input.id === targetHandle)) return null;
    const isTaken = edges.some(
      (edge) => edge.target === target.id && edge.targetHandle === targetHandle,
    );
    if (isTaken) return null;
  }
  const id = edgeIdOf(connection.source, sourceHandle, connection.target, targetHandle);
  if (edges.some((edge) => edge.id === id)) return null;
  const edge: FlowEdge = {
    id,
    source: connection.source,
    sourceHandle,
    target: connection.target,
    ...(targetHandle ? { targetHandle } : {}),
  };
  return hasCycle(toGraph(nodes, [...edges, edge])) ? null : edge;
}

export function isConnectionAllowed(
  connection: Connection | FlowEdge,
  nodes: FlowNode[],
  edges: FlowEdge[],
) {
  return edgeForConnection(connection, nodes, edges) !== null;
}

export function withoutStaleInputs(nodes: FlowNode[], edges: FlowEdge[]) {
  const kept = edges.filter((edge) => {
    const target = nodes.find((node) => node.id === edge.target);
    const inputs = target ? inputsOfNode(target) : [];
    return inputs.length === 0 || inputs.some((input) => input.id === edge.targetHandle);
  });
  return kept.length === edges.length ? edges : kept;
}

export function triggerNodesOf(nodes: FlowNode[]) {
  return nodes.filter((node) => isTriggerType(node.data.nodeType));
}
