import type { JsonValue } from "@repo/engine/graph";
import { mergeShapes, shapeOfValue } from "@repo/engine/plugins";
import type { OutputShape } from "@repo/engine/plugins";

export type NodeSample = { output: OutputShape | null; input: OutputShape | null };

export type SampleStep = {
  nodeId: string;
  status: "success" | "error";
  input: JsonValue;
  output: JsonValue;
};

const maxStepsPerNode = 25;

function seen(shape: OutputShape): OutputShape {
  return {
    ...shape,
    seen: true,
    ...(shape.fields
      ? {
          fields: Object.fromEntries(
            Object.entries(shape.fields).map(([name, inner]) => [name, seen(inner)]),
          ),
        }
      : {}),
    ...(shape.items ? { items: seen(shape.items) } : {}),
  };
}

function merged(values: JsonValue[]): OutputShape | null {
  let shape: OutputShape | null = null;
  for (const value of values) {
    const next = shapeOfValue(value);
    shape = shape ? mergeShapes(shape, next) : next;
  }
  return shape ? seen(shape) : null;
}

export function samplesOf(steps: SampleStep[]): Record<string, NodeSample> {
  const byNode = new Map<string, SampleStep[]>();
  for (const step of steps) {
    if (step.status !== "success") continue;
    const list = byNode.get(step.nodeId) ?? [];
    if (list.length < maxStepsPerNode) list.push(step);
    byNode.set(step.nodeId, list);
  }
  const samples: Record<string, NodeSample> = {};
  for (const [nodeId, list] of byNode) {
    samples[nodeId] = {
      output: merged(list.map((step) => step.output)),
      input: merged(list.map((step) => step.input)),
    };
  }
  return samples;
}
