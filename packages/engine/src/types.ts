import type { JsonValue, WorkflowGraph } from "./graph.ts";
import type {
  InstalledPlugin,
  InstallValues,
  MysqlConnection,
  MysqlResult,
  PostgresConnection,
  PostgresResult,
} from "./plugins/contract.ts";
import type { FileStore } from "./plugins/files.ts";
import type { Registry } from "./plugins/registry.ts";

export type StepStatus = "success" | "error";

export type ToolApprovalRequest = {
  id: string;
  tool: string;
  nodeId: string;
  args: JsonValue;
  requestedAt: number;
};

export type ToolApproval = {
  id: string;
  decision: "approved" | "rejected";
  decidedBy: string | null;
  via: string;
  reason: string | null;
  requestedAt: number;
  decidedAt: number;
};

// waitMs is the wait before the next try. notRetried says why a failed try was the last one.
export type StepAttempt = {
  startedAt: number;
  finishedAt: number;
  error: string | null;
  waitMs?: number;
  retryAfter?: boolean;
  notRetried?: string;
};

export type StepRecord = {
  nodeId: string;
  seq: number;
  status: StepStatus;
  input: JsonValue;
  output: JsonValue;
  error: string | null;
  startedAt: number;
  finishedAt: number;
  approval?: ToolApproval;
  attempts?: StepAttempt[];
};

export type WebhookResponse = {
  status: number;
  headers: Record<string, string>;
  body: JsonValue;
};

export type WorkflowCallResult = { output: JsonValue } | { waitingRunId: string };

export type WaitForm = {
  title: string;
  description: string;
  fields: JsonValue;
  completionTitle: string;
  completionMessage: string;
};

export type WaitRequest =
  | { kind: "time"; until: number }
  | { kind: "webhook"; until: number; method: string }
  | { kind: "form"; until: number; form: WaitForm }
  | { kind: "workflow"; until: null; runId: string }
  | { kind: "approval"; until: number; approval: ToolApprovalRequest }
  | { kind: "retry"; until: number; maxTries: number; attempts: StepAttempt[] };

export type WaitKind = WaitRequest["kind"];

export type JournalEntry = { output: JsonValue; handles: string[]; failed?: true };

export type PendingWait = {
  nodeId: string;
  key: string;
  seq: number;
  startedAt: number;
  request: WaitRequest;
  state: JsonValue;
  attempts?: StepAttempt[];
};

export type LoopPass = { item: JsonValue; index: number; items: JsonValue[] };

export type LoopPlan =
  | { mode: "items"; items: JsonValue[]; batchSize: number }
  | { mode: "until"; until: string; maxPasses: number };

// plan, decided and ended are missing on a loop saved before batches and until loops existed, which went through items one at a time.
export type JournalLoop = {
  items: JsonValue[];
  startedAt: number;
  seq: number;
  plan?: LoopPlan;
  decided?: number;
  ended?: number;
};

export type RunJournal = {
  entries: Record<string, JournalEntry>;
  loops: Record<string, JournalLoop>;
  parked: Record<string, PendingWait>;
  recorded: number;
  seq: number;
};

export type ResumeInput = { journal: RunJournal; wait: PendingWait; payload: JsonValue };

export type RunInfo = { id: string; resumeUrl: string; resumeFormUrl: string };

export type PostgresDriverInput = PostgresConnection & {
  address: string;
  text: string;
  params: JsonValue[];
  maxRows: number;
  maxResultBytes: number;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type PostgresDriver = (input: PostgresDriverInput) => Promise<PostgresResult>;

export type MysqlDriverInput = MysqlConnection & {
  address: string;
  text: string;
  params: JsonValue[];
  maxRows: number;
  maxResultBytes: number;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type MysqlDriver = (input: MysqlDriverInput) => Promise<MysqlResult>;

export type EngineHost = {
  storage: {
    get: (key: string) => Promise<JsonValue>;
    set: (key: string, value: JsonValue) => Promise<void>;
    delete: (key: string) => Promise<void>;
    increment: (key: string, by: number) => Promise<number>;
  };
  files?: FileStore;
  postgres?: PostgresDriver;
  mysql?: MysqlDriver;
  runWorkflow: (
    workflowId: string,
    input: JsonValue,
    signal?: AbortSignal,
  ) => Promise<WorkflowCallResult>;
  respond: (response: WebhookResponse) => void;
  saveInstalledPlugin?: (
    id: string,
    values: InstallValues,
    replaced: InstallValues,
  ) => Promise<void>;
};

export type EngineLimits = {
  sandboxMemoryBytes: number;
  codeTimeoutMs: number;
  maxLoopIterations: number;
  inlineWaitMs: number;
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
  inlineWaitMs: 60_000,
  maxWaitMs: 365 * 24 * 60 * 60_000,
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
  run?: RunInfo;
  workflowId?: string;
  timezone?: string;
  deadline?: number;
  resume?: ResumeInput;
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
  loop: { item: JsonValue; index: number; items?: JsonValue[] } | null;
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
  run?: RunInfo;
  workflowId?: string;
  timezone?: string;
  deadline?: number;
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

export type ExecuteResult =
  | {
      status: "success" | "error" | "canceled";
      output: JsonValue;
      error: ExecuteError | null;
    }
  | {
      status: "waiting";
      output: JsonValue;
      error: null;
      journal: RunJournal;
      wait: PendingWait;
    };
