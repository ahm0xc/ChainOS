import type { GraphAnnotation, GraphNode, GraphSection, WorkflowGraph } from "@repo/engine/graph";
import { inputHandlesOf, nodeHandlesOf } from "@repo/engine/registry";

export type Rect = { x: number; y: number; width: number; height: number };

export const nodeWidth = 224;
export const nodeHeight = 56;
export const noteSize = { width: 240, height: 160 };
export const sectionSize = { width: 480, height: 280 };
export const videoSize = { width: 400, height: 225 };
export const annotationMinSize = { width: 140, height: 80 };

const noteLineHeight = 20;
const noteMinHeight = 72;
const noteCharsPerLine = 34;

export function noteSizeFor(text: string) {
  const lines = text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / noteCharsPerLine)), 0);
  return {
    width: noteSize.width,
    height: Math.min(Math.max(noteMinHeight, 32 + lines * noteLineHeight), 640),
  };
}

const branchRowHeight = 28;
const branchListPadding = 9;
export const sectionPadding = { top: 52, side: 18, bottom: 22 };

export function estimatedNodeRect(node: GraphNode): Rect {
  const rowLists = [
    inputHandlesOf(node.type, node.config).length,
    nodeHandlesOf(node).filter((handle) => handle.label !== null).length,
  ].filter((rows) => rows > 0);
  return {
    x: node.position.x,
    y: node.position.y,
    width: nodeWidth,
    height: rowLists.reduce(
      (height, rows) => height + branchListPadding + rows * branchRowHeight,
      nodeHeight,
    ),
  };
}

export function annotationRect(annotation: GraphAnnotation): Rect {
  return { ...annotation.position, ...annotation.size };
}

export function boundsOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function sectionRectAround(rects: Rect[]): Rect | null {
  const bounds = boundsOf(rects);
  if (!bounds) return null;
  return {
    x: Math.round(bounds.x - sectionPadding.side),
    y: Math.round(bounds.y - sectionPadding.top),
    width: Math.round(bounds.width + sectionPadding.side * 2),
    height: Math.round(bounds.height + sectionPadding.top + sectionPadding.bottom),
  };
}

export function isInside(rect: Rect, frame: Rect) {
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  return x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height;
}

export function isEnclosed(rect: Rect, frame: Rect) {
  return (
    rect.x >= frame.x &&
    rect.y >= frame.y &&
    rect.x + rect.width <= frame.x + frame.width &&
    rect.y + rect.height <= frame.y + frame.height
  );
}

export function overlaps(a: Rect, b: Rect) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function sectionsOf(graph: WorkflowGraph) {
  return (graph.annotations ?? []).filter(
    (annotation): annotation is GraphSection => annotation.kind === "section",
  );
}

export function nodesInSection(graph: WorkflowGraph, section: GraphSection) {
  const frame = annotationRect(section);
  return graph.nodes.filter((node) => isInside(estimatedNodeRect(node), frame));
}
