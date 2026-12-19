import type { JsonValue, WorkflowGraph } from "./graph.ts";
import type { InstalledPlugin } from "./plugins/contract.ts";
import type { FileStore } from "./plugins/files.ts";
import type { Registry } from "./plugins/registry.ts";

export type StepStatus = "success" | "error";

export type StepRecord = {
  nodeId: string;
  seq: number;
  status: StepStatus;
  input: JsonValue;
  output: JsonValue;
  error: string | null;
  startedAt: number;
  finishedAt: number;
};

export type WebhookResponse = {
  status: number;
  headers: Record<string, string>;
  body: JsonValue;
};

export type EngineHost = {
  storage: {
    get: (key: string) => Promise<JsonValue>;
    set: (key: string, value: JsonValue) => Promise<void>;
    delete: (key: string) => Promise<void>;
    increment: (key: string, by: number) => Promise<number>;
  };
  files?: FileStore;
  runWorkflow: (workflowId: string, input: JsonValue, signal?: AbortSignal) => Promise<JsonValue>;
  respond: (response: WebhookResponse) => void;
};

export type EngineLimits = {
  sandboxMemoryBytes: number;
  codeTimeoutMs: number;
  maxLoopIterations: number;
  maxWaitMs: number;
  maxRecordedSteps: number;
  maxConcurrentNodes: number;
  maxHttpResponseBytes: number;
  maxHttpRequestBytes: number;
  maxFileBytes: number;
  allowPrivateNetwork: boolean;
};

export const defaultLimits: EngineLimits = {
  sandboxMemoryBytes: 32 * 1024 * 1024,
  codeTimeoutMs: 10_000,
  maxLoopIterations: 1000,
  maxWaitMs: 5 * 60_000,
  maxRecordedSteps: 500,
  maxConcurrentNodes: 10,
  maxHttpResponseBytes: 5 * 1024 * 1024,
  maxHttpRequestBytes: 5 * 1024 * 1024,
  maxFileBytes: 5 * 1024 * 1024,
  allowPrivateNetwork: false,
};

export type ExecuteOptions = {
  graph: WorkflowGraph;
  triggerNodeId: string;
  triggerPayload: JsonValue;
  secrets: Record<string, string>;
  installedPlugins?: Record<string, InstalledPlugin>;
  registry?: Registry;
  host: EngineHost;
  limits: EngineLimits;
  signal?: AbortSignal;
  onNodeStart?: (nodeId: string) => void;
  onNodeEnd?: (nodeId: string) => void;
  onStep: (step: StepRecord) => void | Promise<void>;
};

export type NodeTestScope = {
  trigger: JsonValue;
  nodes: Record<string, JsonValue>;
  loop: { item: JsonValue; index: number } | null;
};

export type NodeTestOptions = {
  graph: WorkflowGraph;
  nodeId: string;
  scope: NodeTestScope;
  secrets: Record<string, string>;
  installedPlugins?: Record<string, InstalledPlugin>;
  registry?: Registry;
  host: EngineHost;
  limits: EngineLimits;
  signal?: AbortSignal;
};

export type NodeTestResult = {
  status: "success" | "error" | "canceled";
  input: JsonValue;
  output: JsonValue;
  handles: string[];
  error: string | null;
  warnings: string[];
  startedAt: number;
  finishedAt: number;
};

export type ExecuteError = { message: string; nodeId: string | null };

export type ExecuteResult = {
  status: "success" | "error" | "canceled";
  output: JsonValue;
  error: ExecuteError | null;
};
