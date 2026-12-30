import { z } from "zod";

export const nodeTypePattern = /^[a-z][a-z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)?$/;

export type NodeType = string;

export const defaultHandle = "out";

export const errorHandle = "error";

export const errorModes = ["stop", "continue", "errorOutput"] as const;

export type ErrorMode = (typeof errorModes)[number];

export const nodeKeyPattern = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const jsonSchema: z.ZodType<JsonValue> = z.json();

export const maxNodeTries = 10;
export const maxRetryWaitMs = 24 * 60 * 60_000;
export const minNodeTimeoutMs = 1000;
export const maxNodeTimeoutMs = 60 * 60_000;

export const retryBackoffs = ["fixed", "linear", "exponential"] as const;

export type RetryBackoff = (typeof retryBackoffs)[number];

// transient: network errors, timeouts, 408, 425, 429 and 5xx. rejected: only failures where the
// service turned the request away before acting on it, for actions that must not happen twice.
export const retryOnModes = ["transient", "rejected", "any"] as const;

export type RetryOn = (typeof retryOnModes)[number];

// Settings saved before backoff existed have no on. They keep retrying every error after the same
// wait, without Retry-After, and the HTTP retries of the node's own requests still apply.
export const nodeRetrySchema = z.object({
  maxTries: z.number().int().min(2).max(maxNodeTries).default(3),
  waitMs: z.number().int().min(0).max(maxRetryWaitMs).default(1000),
  backoff: z.enum(retryBackoffs).optional(),
  maxWaitMs: z.number().int().min(0).max(maxRetryWaitMs).optional(),
  jitter: z.boolean().optional(),
  on: z.enum(retryOnModes).optional(),
});

export type NodeRetry = z.infer<typeof nodeRetrySchema>;

export const graphNodeSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.string().max(128).regex(nodeTypePattern),
  key: z.string().regex(nodeKeyPattern).max(64),
  position: z.object({ x: z.number(), y: z.number() }),
  config: z.record(z.string(), jsonSchema),
  onError: z.enum(errorModes).default("stop"),
  retry: nodeRetrySchema.optional(),
  timeoutMs: z.number().int().min(minNodeTimeoutMs).max(maxNodeTimeoutMs).optional(),
  needsApproval: z.boolean().optional(),
});

export const graphEdgeSchema = z.object({
  id: z.string().min(1).max(160),
  source: z.string().min(1).max(64),
  sourceHandle: z.string().min(1).max(64).default(defaultHandle),
  target: z.string().min(1).max(64),
  targetHandle: z.string().min(1).max(64).optional(),
});

export const annotationColors = ["gray", "amber", "green", "blue", "purple", "red"] as const;

export type AnnotationColor = (typeof annotationColors)[number];

export const noteTextMax = 4000;
export const sectionTitleMax = 80;
export const videoUrlMax = 2048;
export const annotationSizeMax = 20_000;
export const annotationsMax = 100;

const annotationFrame = {
  id: z.string().min(1).max(64),
  position: z.object({ x: z.number(), y: z.number() }),
  size: z.object({
    width: z.number().min(40).max(annotationSizeMax),
    height: z.number().min(40).max(annotationSizeMax),
  }),
  color: z.enum(annotationColors).default("gray"),
};

export const graphNoteSchema = z.object({
  ...annotationFrame,
  kind: z.literal("note"),
  text: z.string().max(noteTextMax),
});

export const graphSectionSchema = z.object({
  ...annotationFrame,
  kind: z.literal("section"),
  title: z.string().max(sectionTitleMax),
});

export const graphVideoSchema = z.object({
  ...annotationFrame,
  kind: z.literal("video"),
  url: z.string().max(videoUrlMax),
});

export const graphAnnotationSchema = z.discriminatedUnion("kind", [
  graphNoteSchema,
  graphSectionSchema,
  graphVideoSchema,
]);

export const workflowGraphSchema = z.object({
  nodes: z.array(graphNodeSchema).max(200),
  edges: z.array(graphEdgeSchema).max(600),
  annotations: z.array(graphAnnotationSchema).max(annotationsMax).optional(),
});

export type GraphNode = z.infer<typeof graphNodeSchema>;
export type GraphEdge = z.infer<typeof graphEdgeSchema>;
export type GraphNote = z.infer<typeof graphNoteSchema>;
export type GraphSection = z.infer<typeof graphSectionSchema>;
export type GraphVideo = z.infer<typeof graphVideoSchema>;
export type GraphAnnotation = z.infer<typeof graphAnnotationSchema>;
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>;

export const emptyGraph: WorkflowGraph = { nodes: [], edges: [] };

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function rewriteStrings(value: JsonValue, rewrite: (text: string) => string): JsonValue {
  if (typeof value === "string") return rewrite(value);
  if (Array.isArray(value)) return value.map((item) => rewriteStrings(item, rewrite));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, inner]) => [name, rewriteStrings(inner, rewrite)]),
    );
  }
  return value;
}

export function renameKeyReferences(
  config: Record<string, JsonValue>,
  previousKey: string,
  nextKey: string,
): Record<string, JsonValue> {
  const escaped = escapeRegExp(previousKey);
  // A nodes property of something else, such as trigger.nodes, is not a reference, but ...nodes is.
  // Neither is nodes on the line after a comment that ends with a dot such a property.
  const nodes = "(?<![\\w$]|(?<!\\.\\.)\\.[^\\S\\r\\n]*)(nodes\\s*";
  // A space after the dot means a sentence that ends in "nodes." far more often than it means code.
  const dotted = new RegExp(`${nodes}(?:\\?\\.|\\.))${escaped}(?![\\w$])`, "g");
  const bracketed = new RegExp(
    `${nodes}(?:\\?\\.\\s*)?\\[\\s*)(['"\`])${escaped}\\2(?=\\s*\\])`,
    "g",
  );
  const rewrite = (text: string) =>
    text
      .replace(dotted, (_match, access: string) => `${access}${nextKey}`)
      .replace(
        bracketed,
        (_match, access: string, quote: string) => `${access}${quote}${nextKey}${quote}`,
      );
  return rewriteStrings(config, rewrite) as Record<string, JsonValue>;
}

export function canonicalGraphJson(graph: WorkflowGraph) {
  const nodes = [...graph.nodes]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((node) => ({
      id: node.id,
      type: node.type,
      key: node.key,
      position: { x: node.position.x, y: node.position.y },
      config: sortKeysDeep(node.config),
      onError: node.onError,
      ...(node.retry ? { retry: canonicalRetryOf(node.retry) } : {}),
      ...(node.timeoutMs === undefined ? {} : { timeoutMs: node.timeoutMs }),
      ...(node.needsApproval ? { needsApproval: true } : {}),
    }));
  const edges = [...graph.edges]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      sourceHandle: edge.sourceHandle,
      target: edge.target,
      ...(edge.targetHandle === undefined ? {} : { targetHandle: edge.targetHandle }),
    }));
  const annotations = [...(graph.annotations ?? [])]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((annotation) => ({
      id: annotation.id,
      kind: annotation.kind,
      position: { x: annotation.position.x, y: annotation.position.y },
      size: { width: annotation.size.width, height: annotation.size.height },
      color: annotation.color,
      ...annotationContentOf(annotation),
    }));
  // Annotations are left out when there are none so graphs saved before they existed keep their hash.
  return JSON.stringify(annotations.length > 0 ? { nodes, edges, annotations } : { nodes, edges });
}

// Fields that are not set are left out so nodes saved before they existed keep their hash.
function canonicalRetryOf(retry: NodeRetry) {
  return {
    maxTries: retry.maxTries,
    waitMs: retry.waitMs,
    ...(retry.backoff === undefined ? {} : { backoff: retry.backoff }),
    ...(retry.maxWaitMs === undefined ? {} : { maxWaitMs: retry.maxWaitMs }),
    ...(retry.jitter === undefined ? {} : { jitter: retry.jitter }),
    ...(retry.on === undefined ? {} : { on: retry.on }),
  };
}

function annotationContentOf(annotation: GraphAnnotation) {
  if (annotation.kind === "note") return { text: annotation.text };
  if (annotation.kind === "video") return { url: annotation.url };
  return { title: annotation.title };
}

function sortKeysDeep(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, inner]) => [key, sortKeysDeep(inner)]),
    );
  }
  return value;
}
