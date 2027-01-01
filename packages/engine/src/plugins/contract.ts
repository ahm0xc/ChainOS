import type { z } from "zod";

import type { Evaluate } from "../expressions.ts";
import type { GraphNode, JsonValue } from "../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../http.ts";
import type {
  EngineHost,
  EngineLimits,
  ToolApproval,
  WaitRequest,
  WebhookResponse,
} from "../types.ts";
import type { FileValue } from "./files.ts";
import type { OutputShape } from "./output.ts";
import type { SetupDefinition } from "./setup.ts";

export const corePluginId = "core";

export type IconName = string;

export type Pair = { key: string; value: string };

type FieldBase = {
  name: string;
  label: string;
  help?: string;
  placeholder?: string;
  showWhen?: { field: string; equals: string[] };
};

export type RowColumn =
  | { kind: "text"; name: string; label: string; placeholder?: string; expression?: boolean }
  | { kind: "select"; name: string; label: string; options: { value: string; label: string }[] };

export type FieldSpec =
  | (FieldBase & { kind: "text" })
  | (FieldBase & { kind: "textarea"; rows?: number })
  | (FieldBase & { kind: "code"; language: "javascript" | "json" })
  | (FieldBase & {
      kind: "select";
      options: { value: string; label: string; help?: string }[];
    })
  | (FieldBase & { kind: "pairs"; keyPlaceholder: string; valuePlaceholder: string })
  | (FieldBase & { kind: "cases" })
  | (FieldBase & { kind: "inputs" })
  | (FieldBase & { kind: "input"; inputs: string; emptyLabel: string })
  | (FieldBase & { kind: "rows"; columns: RowColumn[]; addLabel: string; max: number })
  | (FieldBase & { kind: "conditions" })
  | (FieldBase & { kind: "rules" })
  | (FieldBase & { kind: "formFields" })
  | (FieldBase & { kind: "workflow" })
  | (FieldBase & { kind: "timezone" })
  | (FieldBase & { kind: "plugin"; plugin: string; install: string })
  | (FieldBase & { kind: "credential" });

export type InstallFieldSpec = FieldBase &
  (
    | { kind: "text" | "secret" }
    | { kind: "select"; options: { value: string; label: string }[] }
  ) & {
    optional?: boolean;
    redact?: false;
  };

export type NodeCategory = "trigger" | "action" | "logic" | "data";

export type OutputHandle = { id: string; label: string | null };

export type InputHandle = { id: string; label: string };

export type NodeDocs = { result?: string; outputs?: string; inputs?: string };

export type NodeInputStatus = "arrived" | "skipped" | "failed";

// One entry per connection that leads into the node. skipped means the connection's branch was not
// taken, and failed means the node before it failed and passed { error } on.
export type NodeInput = {
  handle: string | null;
  nodeId: string;
  nodeKey: string;
  status: NodeInputStatus;
  output: JsonValue;
};

export type NodeResult = { output: JsonValue; handles?: string[] };

export type InstallValues = Record<string, string>;

export type InstalledPlugin = {
  id: string;
  plugin: string;
  type: string;
  name: string;
  values: InstallValues;
};

export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "PROPFIND"
  | "REPORT"
  | "HEAD";

export type PluginHttpRequest = {
  method?: HttpMethod;
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  body?: string | null;
  bodyBytes?: Uint8Array;
  json?: JsonValue;
  timeoutMs?: number;
  retries?: number;
  failOnErrorStatus?: boolean;
  sameOrigin?: boolean;
};

export type HttpFileResponse = HttpResponseOutput & { file: FileValue | null };

export type PluginHttp = {
  request: (input: PluginHttpRequest) => Promise<HttpResponseOutput>;
  download: (input: PluginHttpRequest) => Promise<HttpBytesResponse>;
  downloadFile: (
    input: PluginHttpRequest,
    file: { name: string; mimeType?: string },
  ) => Promise<HttpFileResponse>;
};

export type PluginFiles = {
  create: (input: { name: string; mimeType: string; bytes: Uint8Array }) => Promise<FileValue>;
  bytes: (file: FileValue, maxBytes: number) => Promise<Uint8Array>;
  chunks: (file: FileValue, chunkBytes: number) => AsyncGenerator<Uint8Array>;
};

export type PluginStorage = EngineHost["storage"];

export type PluginSocket = {
  read: () => Promise<Uint8Array | null>;
  write: (data: Uint8Array | string) => Promise<void>;
  startTls: () => Promise<void>;
  close: () => void;
};

export type PluginSocketRequest = {
  host: string;
  port: number;
  tls: boolean;
  timeoutMs?: number;
};

export type PluginNet = {
  connect: (input: PluginSocketRequest) => Promise<PluginSocket>;
};

export type PostgresSslMode = "disable" | "prefer" | "require" | "verify-full";

export type PostgresConnection = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: PostgresSslMode;
};

export type PostgresResult = {
  rows: Record<string, JsonValue>[];
  rowCount: number;
  fields: { name: string; type: string }[];
  truncated: boolean;
};

export type PluginPostgresRequest = {
  connection: PostgresConnection;
  text: string;
  params?: JsonValue[];
  maxRows?: number;
  timeoutMs?: number;
};

export type PluginPostgres = {
  query: (input: PluginPostgresRequest) => Promise<PostgresResult>;
};

export type MysqlSslMode = "disable" | "prefer" | "require" | "verify-full";

export type MysqlConnection = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: MysqlSslMode;
};

export type MysqlResult = {
  rows: Record<string, JsonValue>[];
  rowCount: number;
  fields: { name: string; type: string }[];
  truncated: boolean;
  insertId: number | string | null;
};

export type PluginMysqlRequest = {
  connection: MysqlConnection;
  text: string;
  params?: JsonValue[];
  maxRows?: number;
  timeoutMs?: number;
};

export type PluginMysql = {
  query: (input: PluginMysqlRequest) => Promise<MysqlResult>;
};

export type PluginContext = {
  http: PluginHttp;
  net: PluginNet;
  postgres: PluginPostgres;
  mysql: PluginMysql;
  files: PluginFiles;
  storage: PluginStorage;
  limits: EngineLimits;
  signal?: AbortSignal;
};

export type HttpAuth = {
  headers?: Record<string, string>;
  query?: Record<string, string>;
  hosts?: string[];
};

export type HttpAuthContext = {
  values: InstallValues;
  http: PluginHttp;
  save: (values: InstallValues) => Promise<void>;
  signal?: AbortSignal;
};

export type ResolvedHttpAuth = {
  name: string;
  headers: Record<string, string>;
  query: Record<string, string>;
};

export type NodeToolResult = { output: JsonValue; error: string | null };

export type NodeTool = {
  name: string;
  nodeId: string;
  description: string;
  parameters: { [key: string]: JsonValue };
  needsApproval: boolean;
  call: (args: { [key: string]: JsonValue }, approval?: ToolApproval) => Promise<NodeToolResult>;
};

export type NodeContext<TConfig> = PluginContext & {
  node: GraphNode;
  config: TConfig;
  installed: InstallValues | null;
  saveInstalled: (values: InstallValues) => Promise<void>;
  // Signs a request to url with a saved credential, and refuses when the credential may not be sent there.
  httpAuth: (installedId: string, url: string) => Promise<ResolvedHttpAuth>;
  triggerPayload: JsonValue;
  workflowId?: string;
  // The time zone of the project, which a date written without a zone is read in.
  timezone: string;
  // Epoch milliseconds at which the run is stopped.
  deadline?: number;
  evaluate: Evaluate;
  runCode: (code: string) => Promise<JsonValue>;
  host: EngineHost;
  setInput: (input: JsonValue) => void;
  resumed: { payload: JsonValue; state: JsonValue; startedAt: number } | null;
  suspend: (request: WaitRequest, state?: JsonValue) => never;
  tools: NodeTool[];
  inputs: NodeInput[];
};

export type ConfigSchema = z.ZodObject;

type NodeBase<TConfig extends ConfigSchema> = {
  label: string;
  description: string;
  category?: NodeCategory;
  keyPrefix: string;
  version?: number;
  icon?: IconName;
  config: TConfig;
  fields: FieldSpec[];
  install?: string;
  templates?: "resolve" | "raw";
  suspends?: boolean;
  // A try that fails after the node was resumed is followed by one that starts from what the node
  // saved when it paused, as an agent goes on with its conversation. Other nodes start afresh.
  resumesOnRetry?: boolean;
  // Nodes connected to this output are not run in turn. They become tools the node calls while it runs.
  toolHandle?: string;
  docs?: NodeDocs;
  output?: OutputShape | ((config: z.output<TConfig>) => OutputShape);
  sample?: JsonValue | ((config: z.output<TConfig>) => JsonValue);
  outputs?: (config: z.output<TConfig>) => OutputHandle[];
  // A node that declares inputs takes each connection on one of them and reads what arrived from context.inputs.
  inputs?: (config: z.output<TConfig>) => InputHandle[];
  validate?: (config: Record<string, JsonValue>) => string | null;
  upgrade?: (config: Record<string, JsonValue>) => Record<string, JsonValue>;
};

export type ActionDefinition<TConfig extends ConfigSchema = ConfigSchema> = NodeBase<TConfig> & {
  run: (context: NodeContext<z.output<TConfig>>) => Promise<NodeResult>;
};

export type WebhookRequest = {
  method: string;
  url?: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  body: JsonValue;
  text: string;
  files?: Record<string, FileValue>;
  claims?: JsonValue;
};

// password, value, key and secret each hold a reference to a project secret, never the secret itself.
export type WebhookAuth =
  | { type: "none" }
  | { type: "basic"; username: string; password: string }
  | { type: "header"; name: string; value: string }
  | { type: "jwt"; algorithm: string; key: string; issuer: string; audience: string }
  | {
      type: "hmac";
      secret: string;
      header: string;
      algorithm: "sha1" | "sha256" | "sha512";
      encoding: "hex" | "base64";
      prefix: string;
    };

// What the host checks before a request may start a run, and how it answers.
export type WebhookAccess = {
  auth: WebhookAuth;
  allowedIps: string[];
  allowedOrigins: string[];
  ignoreBots: boolean;
  acceptFiles: boolean;
  respond: "immediately" | "finished" | "node";
  response: { status: number | null; headers: Record<string, string>; body: string };
};

// A delivery whose dedupeKey the trigger has already seen is answered without starting a run.
// store saves a value in the project's storage, under the plugin's id, for a request that starts no run.
export type WebhookParseResult =
  | { payload: JsonValue; response?: WebhookResponse; dedupeKey?: string }
  | { response: WebhookResponse; store?: { key: string; value: JsonValue } };

export type WebhookParseContext<TConfig> = {
  request: WebhookRequest;
  config: TConfig;
  installed: InstallValues | null;
  state?: JsonValue;
};

export type WebhookHookContext<TConfig> = PluginContext & {
  config: TConfig;
  installed: InstallValues | null;
  saveInstalled?: (values: InstallValues) => Promise<void>;
  webhookUrl: string;
};

export type WebhookTriggerSpec<TConfig> = {
  kind: "webhook";
  method?: (config: TConfig) => HttpMethod | "ANY";
  respondsLater?: (config: TConfig) => boolean;
  access?: (config: TConfig) => WebhookAccess;
  continues?: (payload: JsonValue) => boolean;
  parse: (
    context: WebhookParseContext<TConfig>,
  ) => Promise<WebhookParseResult> | WebhookParseResult;
  enable?: (context: WebhookHookContext<TConfig>) => Promise<JsonValue | void>;
  disable?: (context: WebhookHookContext<TConfig> & { state: JsonValue }) => Promise<void>;
  // Called about once an hour while the workflow is on, for services whose webhooks expire.
  // A returned value replaces the stored state, and returning nothing keeps it.
  renew?: (
    context: WebhookHookContext<TConfig> & { state: JsonValue },
  ) => Promise<JsonValue | void>;
};

export type PollResult = { items: JsonValue[]; state: JsonValue };

export type PollContext<TConfig> = PluginContext & {
  config: TConfig;
  installed: InstallValues | null;
  saveInstalled?: (values: InstallValues) => Promise<void>;
  state: JsonValue;
  limit: number;
};

// A poll trigger is checked on a timer while its workflow is published and on. Each item starts one run.
// state is null on the first check, which should record where to start from and return no items.
// Return at most limit items, oldest first, with the state that comes right after the last one returned.
export type PollTriggerSpec<TConfig> = {
  kind: "poll";
  everyMinutes?: (config: TConfig) => number;
  poll: (context: PollContext<TConfig>) => Promise<PollResult>;
};

export type TriggerSpec<TConfig> =
  | { kind: "manual" }
  | { kind: "schedule" }
  | { kind: "form" }
  | { kind: "error" }
  | WebhookTriggerSpec<TConfig>
  | PollTriggerSpec<TConfig>;

export type TriggerKind = TriggerSpec<unknown>["kind"];

export type TriggerDefinition<TConfig extends ConfigSchema = ConfigSchema> = NodeBase<TConfig> &
  TriggerSpec<z.output<TConfig>>;

export type PluginHttpLimits = { maxTimeoutMs?: number };

export type PluginNetRules = { anyHost?: boolean; minPort?: number };

export type InstallTestContext = {
  values: InstallValues;
  http: PluginHttp;
  net: PluginNet;
  postgres?: PluginPostgres;
  mysql?: PluginMysql;
  signal?: AbortSignal;
};

export type OAuthEndpoint = string | ((values: InstallValues) => string);

export type OAuthDefinition = {
  provider?: string;
  // Names the OAuth app the server can supply itself, so a user can sign in without registering one.
  managedClient?: string;
  apiName: string;
  missingRefreshTokenHelp?: string;
  storesRequestedScopes?: boolean;
  // The access token and its expiry are saved too, and a refresh token and a client secret are not required.
  storesAccessToken?: boolean;
  clientAuth?: (values: InstallValues) => "body" | "header";
  authorizeUrl: OAuthEndpoint;
  tokenUrl: OAuthEndpoint;
  defaultScopes: string[];
  requiredScopes: string[];
  authorizeParams?: Record<string, string>;
  account: (context: InstallTestContext) => Promise<string>;
};

export type InstallDefinition = {
  label: string;
  description?: string;
  setupGuide: string;
  setup: SetupDefinition;
  fields: InstallFieldSpec[];
  oauth?: OAuthDefinition;
  validate?: (values: InstallValues) => string | null;
  test?: (context: InstallTestContext) => Promise<string | void>;
  // Lets the HTTP Request node send this credential. Without hosts it goes only to the plugin's own hosts.
  httpAuth?: (context: HttpAuthContext) => Promise<HttpAuth> | HttpAuth;
};

export function oauthEndpointOf(endpoint: OAuthEndpoint, values: InstallValues) {
  return typeof endpoint === "function" ? endpoint(values) : endpoint;
}

export type PluginDefinition<
  TInstalls extends Record<string, InstallDefinition> = Record<string, InstallDefinition>,
  TActions extends Record<string, ConfigSchema> = Record<string, ConfigSchema>,
  TTriggers extends Record<string, ConfigSchema> = Record<string, ConfigSchema>,
> = {
  id: string;
  name: string;
  description: string;
  icon: IconName;
  hosts: string[];
  http?: PluginHttpLimits;
  net?: PluginNetRules;
  installs?: TInstalls;
  actions?: {
    [K in keyof TActions]: ActionDefinition<TActions[K]> & {
      install?: keyof TInstalls & string;
    };
  };
  triggers?: {
    [K in keyof TTriggers]: TriggerDefinition<TTriggers[K]> & {
      install?: keyof TInstalls & string;
    };
  };
};

export type AnyPlugin = {
  id: string;
  name: string;
  description: string;
  icon: IconName;
  hosts: string[];
  http?: PluginHttpLimits;
  net?: PluginNetRules;
  installs?: Record<string, InstallDefinition>;
  actions?: Record<string, ActionDefinition>;
  triggers?: Record<string, TriggerDefinition>;
};

export function definePlugin<
  const TInstalls extends Record<string, InstallDefinition>,
  TActions extends Record<string, ConfigSchema>,
  TTriggers extends Record<string, ConfigSchema>,
>(plugin: PluginDefinition<TInstalls, TActions, TTriggers>): AnyPlugin {
  return plugin as AnyPlugin;
}
