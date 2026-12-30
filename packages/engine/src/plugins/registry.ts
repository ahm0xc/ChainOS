import { defaultHandle, errorHandle } from "../graph.ts";
import type { ErrorMode, JsonValue, RetryOn, WorkflowGraph } from "../graph.ts";
import { aiAgentPlugin } from "./ai-agent/index.ts";
import { airtablePlugin } from "./airtable/index.ts";
import { calendarPlugin } from "./calendar/index.ts";
import { calendlyPlugin } from "./calendly/index.ts";
import { clerkPlugin } from "./clerk/index.ts";
import { clickupPlugin } from "./clickup/index.ts";
import type {
  ActionDefinition,
  AnyPlugin,
  ConfigSchema,
  InstallDefinition,
  FieldSpec,
  IconName,
  InputHandle,
  NodeCategory,
  NodeDocs,
  OutputHandle,
  PluginHttpLimits,
  PluginNetRules,
  PollTriggerSpec,
  TriggerDefinition,
  TriggerKind,
  WebhookTriggerSpec,
} from "./contract.ts";
import { corePluginId } from "./contract.ts";
import { corePlugin } from "./core/index.ts";
import { discordPlugin } from "./discord/index.ts";
import { docsPlugin } from "./docs/index.ts";
import { drivePlugin } from "./drive/index.ts";
import { dropboxPlugin } from "./dropbox/index.ts";
import { elevenlabsPlugin } from "./elevenlabs/index.ts";
import { exaPlugin } from "./exa/index.ts";
import { firecrawlPlugin } from "./firecrawl/index.ts";
import { formsPlugin } from "./forms/index.ts";
import { githubPlugin } from "./github/index.ts";
import { gmailPlugin } from "./gmail/index.ts";
import { httpCredentialsPlugin } from "./http-credentials/index.ts";
import { hubspotPlugin } from "./hubspot/index.ts";
import { icloudMailPlugin } from "./icloud-mail/index.ts";
import { icloudPlugin } from "./icloud/index.ts";
import { jiraPlugin } from "./jira/index.ts";
import { linearPlugin } from "./linear/index.ts";
import { meilisearchPlugin } from "./meilisearch/index.ts";
import { microsoftExcelPlugin } from "./microsoft-excel/index.ts";
import { mysqlPlugin } from "./mysql/index.ts";
import { notionPlugin } from "./notion/index.ts";
import { openaiCompatiblePlugin } from "./openai-compatible/index.ts";
import { openrouterPlugin } from "./openrouter/index.ts";
import { outlookCalendarPlugin } from "./outlook-calendar/index.ts";
import { outlookPlugin } from "./outlook/index.ts";
import { exampleOfShape } from "./output.ts";
import type { OutputShape } from "./output.ts";
import { postgresPlugin } from "./postgres/index.ts";
import { redisPlugin } from "./redis/index.ts";
import { resendPlugin } from "./resend/index.ts";
import { revenuecatPlugin } from "./revenuecat/index.ts";
import { s3Plugin } from "./s3/index.ts";
import { sendgridPlugin } from "./sendgrid/index.ts";
import { sheetsPlugin } from "./sheets/index.ts";
import { shopifyPlugin } from "./shopify/index.ts";
import { slackPlugin } from "./slack/index.ts";
import { stripePlugin } from "./stripe/index.ts";
import { supabasePlugin } from "./supabase/index.ts";
import { telegramPlugin } from "./telegram/index.ts";
import { tinyfishPlugin } from "./tinyfish/index.ts";
import { todoistPlugin } from "./todoist/index.ts";
import { twilioPlugin } from "./twilio/index.ts";
import { typeformPlugin } from "./typeform/index.ts";
import { vercelPlugin } from "./vercel/index.ts";
import { whatsappPlugin } from "./whatsapp/index.ts";
import { youtubePlugin } from "./youtube/index.ts";

export type RegisteredPlugin = {
  id: string;
  name: string;
  description: string;
  icon: IconName;
  hosts: string[];
  http: PluginHttpLimits;
  net?: PluginNetRules;
  isCore: boolean;
};

export type RegisteredInstall = InstallDefinition & {
  plugin: RegisteredPlugin;
  name: string;
};

export type RegisteredNode = {
  type: string;
  name: string;
  plugin: RegisteredPlugin;
  label: string;
  description: string;
  category: NodeCategory;
  keyPrefix: string;
  version: number;
  icon: IconName;
  config: ConfigSchema;
  fields: FieldSpec[];
  install: RegisteredInstall | null;
  credentialField: string | null;
  templates: "resolve" | "raw";
  suspends: boolean;
  resumesOnRetry: boolean;
  toolHandle: string | null;
  docs: NodeDocs;
  isTrigger: boolean;
  trigger: {
    kind: TriggerKind;
    webhook: WebhookTriggerSpec<Record<string, unknown>> | null;
    poll: PollTriggerSpec<Record<string, unknown>> | null;
  } | null;
  pollMinutes: (config: Record<string, JsonValue>) => number | null;
  outputs: (config: Record<string, JsonValue>) => OutputHandle[];
  inputs: ((config: Record<string, JsonValue>) => InputHandle[]) | null;
  outputShape: (config: Record<string, JsonValue>) => OutputShape | null;
  sampleOutput: (config: Record<string, JsonValue>) => JsonValue;
  validate: (config: Record<string, JsonValue>) => string | null;
  upgrade: (config: Record<string, JsonValue>) => Record<string, JsonValue>;
  run: ActionDefinition["run"] | null;
};

export const installedPluginField = "plugin";

export const defaultPollMinutes = 5;

export function nodeTypeOf(pluginId: string, name: string) {
  return pluginId === corePluginId ? name : `${pluginId}.${name}`;
}

function registerNode(
  plugin: AnyPlugin,
  registered: RegisteredPlugin,
  name: string,
  definition: ActionDefinition | TriggerDefinition,
  isTrigger: boolean,
): RegisteredNode {
  const type = nodeTypeOf(plugin.id, name);
  const declared = definition.install ? plugin.installs?.[definition.install] : undefined;
  if (definition.install && !declared) {
    throw new Error(
      `${type} uses the install ${definition.install}, which ${plugin.id} does not declare.`,
    );
  }
  const install = declared ? { ...declared, plugin: registered, name: definition.install! } : null;
  const fields: FieldSpec[] = install
    ? [
        {
          kind: "plugin",
          name: installedPluginField,
          label: install.label,
          plugin: plugin.id,
          install: install.name,
        },
        ...definition.fields,
      ]
    : definition.fields;
  const outputs = definition.outputs;
  const inputs = definition.inputs;
  const output = definition.output;
  const sample = definition.sample;
  const trigger =
    isTrigger && "kind" in definition
      ? {
          kind: definition.kind,
          webhook: definition.kind === "webhook" ? definition : null,
          poll: definition.kind === "poll" ? definition : null,
        }
      : null;
  function pollMinutesOf(config: Record<string, JsonValue>) {
    const poll = trigger?.poll;
    if (!poll) return null;
    if (!poll.everyMinutes) return defaultPollMinutes;
    const parsed = definition.config.safeParse(config);
    const minutes = poll.everyMinutes(parsed.success ? parsed.data : definition.config.parse({}));
    return Number.isFinite(minutes) ? Math.max(1, Math.round(minutes)) : defaultPollMinutes;
  }
  function shapeOf(config: Record<string, JsonValue>) {
    if (!output) return null;
    if (typeof output !== "function") return output;
    const parsed = definition.config.safeParse(config);
    return parsed.success ? output(parsed.data) : output(definition.config.parse({}));
  }
  function sampleOf(config: Record<string, JsonValue>): JsonValue {
    if (sample === undefined) {
      const shape = shapeOf(config);
      return shape ? exampleOfShape(shape) : null;
    }
    if (typeof sample !== "function") return sample;
    const parsed = definition.config.safeParse(config);
    return parsed.success ? sample(parsed.data) : sample(definition.config.parse({}));
  }
  return {
    type,
    name,
    plugin: registered,
    label: definition.label,
    description: definition.description,
    category: definition.category ?? (isTrigger ? "trigger" : "action"),
    keyPrefix: definition.keyPrefix,
    version: definition.version ?? 1,
    icon: definition.icon ?? plugin.icon,
    config: definition.config,
    fields,
    install,
    credentialField: fields.find((field) => field.kind === "credential")?.name ?? null,
    templates: definition.templates ?? "resolve",
    suspends: definition.suspends ?? false,
    resumesOnRetry: definition.resumesOnRetry ?? false,
    toolHandle: definition.toolHandle ?? null,
    docs: definition.docs ?? {},
    isTrigger,
    trigger,
    pollMinutes: pollMinutesOf,
    outputs: (config) => {
      if (!outputs) return [{ id: defaultHandle, label: null }];
      const parsed = definition.config.safeParse(config);
      return parsed.success ? outputs(parsed.data) : outputs(definition.config.parse({}));
    },
    inputs: inputs
      ? (config) => {
          const parsed = definition.config.safeParse(config);
          return parsed.success ? inputs(parsed.data) : inputs(definition.config.parse({}));
        }
      : null,
    outputShape: shapeOf,
    sampleOutput: sampleOf,
    validate: (config) => definition.validate?.(config) ?? null,
    upgrade: (config) => definition.upgrade?.(config) ?? config,
    run: "run" in definition ? definition.run : null,
  };
}

export function createRegistry(plugins: readonly AnyPlugin[]) {
  const pluginList: RegisteredPlugin[] = [];
  const nodes: RegisteredNode[] = [];
  const installs: RegisteredInstall[] = [];

  for (const plugin of plugins) {
    if (pluginList.some((item) => item.id === plugin.id)) {
      throw new Error(`Two plugins use the id ${plugin.id}.`);
    }
    const registered: RegisteredPlugin = {
      id: plugin.id,
      name: plugin.name,
      description: plugin.description,
      icon: plugin.icon,
      hosts: plugin.hosts,
      http: plugin.http ?? {},
      net: plugin.net,
      isCore: plugin.id === corePluginId,
    };
    pluginList.push(registered);
    for (const [name, definition] of Object.entries(plugin.installs ?? {})) {
      installs.push({ ...definition, plugin: registered, name });
    }
    for (const [name, definition] of Object.entries(plugin.triggers ?? {})) {
      nodes.push(registerNode(plugin, registered, name, definition, true));
    }
    for (const [name, definition] of Object.entries(plugin.actions ?? {})) {
      nodes.push(registerNode(plugin, registered, name, definition, false));
    }
  }

  const byType = new Map(nodes.map((node) => [node.type, node]));

  function nodeOf(type: string) {
    return byType.get(type) ?? null;
  }

  function isTriggerType(type: string) {
    return nodeOf(type)?.isTrigger ?? false;
  }

  function defaultConfigOf(type: string): Record<string, JsonValue> {
    const definition = nodeOf(type);
    if (!definition) return {};
    const config = definition.config.parse({}) as Record<string, JsonValue>;
    return definition.install ? { [installedPluginField]: "", ...config } : config;
  }

  function shownConfigOf(type: string, config: Record<string, JsonValue>) {
    const upgraded = nodeOf(type)?.upgrade(config) ?? config;
    return { ...defaultConfigOf(type), ...upgraded };
  }

  function outputHandlesOf(type: string, config: Record<string, JsonValue>): OutputHandle[] {
    return nodeOf(type)?.outputs(config) ?? [{ id: defaultHandle, label: null }];
  }

  function inputHandlesOf(type: string, config: Record<string, JsonValue>): InputHandle[] {
    return nodeOf(type)?.inputs?.(config) ?? [];
  }

  function nodeHandlesOf(node: {
    type: string;
    config: Record<string, JsonValue>;
    onError: ErrorMode;
  }): OutputHandle[] {
    const handles = outputHandlesOf(node.type, node.config);
    if (node.onError !== "errorOutput" || handles.length === 0) return handles;
    const labeled = handles.map((handle) =>
      handle.label === null ? { ...handle, label: "Success" } : handle,
    );
    return [...labeled, { id: errorHandle, label: "Error" }];
  }

  function sampleOutputOf(type: string, config: Record<string, JsonValue>): JsonValue {
    return nodeOf(type)?.sampleOutput(config) ?? null;
  }

  function installOf(pluginId: string, name: string) {
    return installs.find((item) => item.plugin.id === pluginId && item.name === name) ?? null;
  }

  function triggerNodesOf(graph: WorkflowGraph) {
    return graph.nodes.filter((node) => isTriggerType(node.type));
  }

  function webhookNodesOf(graph: WorkflowGraph) {
    return graph.nodes.filter((node) => nodeOf(node.type)?.trigger?.kind === "webhook");
  }

  function formNodesOf(graph: WorkflowGraph) {
    return graph.nodes.filter((node) => nodeOf(node.type)?.trigger?.kind === "form");
  }

  function pollNodesOf(graph: WorkflowGraph) {
    return graph.nodes.filter((node) => nodeOf(node.type)?.trigger?.kind === "poll");
  }

  function installFieldOf(type: string) {
    const definition = nodeOf(type);
    if (definition?.install) return installedPluginField;
    return definition?.credentialField ?? null;
  }

  function installedPluginIdsOf(graph: WorkflowGraph) {
    const ids = new Set<string>();
    for (const node of graph.nodes) {
      const field = installFieldOf(node.type);
      const id = field ? node.config[field] : null;
      if (typeof id === "string" && id) ids.add(id);
    }
    return [...ids];
  }

  return {
    plugins: pluginList,
    nodes,
    installs,
    nodeOf,
    isTriggerType,
    defaultConfigOf,
    shownConfigOf,
    outputHandlesOf,
    inputHandlesOf,
    nodeHandlesOf,
    sampleOutputOf,
    installOf,
    triggerNodesOf,
    webhookNodesOf,
    formNodesOf,
    pollNodesOf,
    installFieldOf,
    installedPluginIdsOf,
  };
}

export type Registry = ReturnType<typeof createRegistry>;

export const builtInPlugins: readonly AnyPlugin[] = [
  corePlugin,
  httpCredentialsPlugin,
  discordPlugin,
  gmailPlugin,
  outlookPlugin,
  outlookCalendarPlugin,
  drivePlugin,
  dropboxPlugin,
  formsPlugin,
  docsPlugin,
  sheetsPlugin,
  microsoftExcelPlugin,
  airtablePlugin,
  slackPlugin,
  telegramPlugin,
  whatsappPlugin,
  twilioPlugin,
  calendarPlugin,
  calendlyPlugin,
  icloudPlugin,
  icloudMailPlugin,
  resendPlugin,
  aiAgentPlugin,
  openrouterPlugin,
  elevenlabsPlugin,
  firecrawlPlugin,
  exaPlugin,
  tinyfishPlugin,
  supabasePlugin,
  openaiCompatiblePlugin,
  revenuecatPlugin,
  s3Plugin,
  clerkPlugin,
  githubPlugin,
  youtubePlugin,
  notionPlugin,
  typeformPlugin,
  vercelPlugin,
  linearPlugin,
  meilisearchPlugin,
  todoistPlugin,
  clickupPlugin,
  shopifyPlugin,
  hubspotPlugin,
  stripePlugin,
  redisPlugin,
  postgresPlugin,
  jiraPlugin,
  mysqlPlugin,
  sendgridPlugin,
];

export const registry = createRegistry(builtInPlugins);

export const {
  plugins,
  nodes: nodeDefinitions,
  installs,
  nodeOf,
  isTriggerType,
  defaultConfigOf,
  shownConfigOf,
  outputHandlesOf,
  inputHandlesOf,
  nodeHandlesOf,
  sampleOutputOf,
  installOf,
  triggerNodesOf,
  webhookNodesOf,
  formNodesOf,
  pollNodesOf,
  installFieldOf,
  installedPluginIdsOf,
} = registry;

// Plugin actions and HTTP requests other than GET may send, create or change something.
export function hasSideEffects(type: string, config: Record<string, JsonValue>) {
  const definition = nodeOf(type);
  if (!definition || definition.isTrigger) return false;
  if (type === "http_request") return config.method !== undefined && config.method !== "GET";
  return !definition.plugin.isCore;
}

export function defaultRetryOnOf(type: string, config: Record<string, JsonValue>): RetryOn {
  return hasSideEffects(type, config) ? "rejected" : "transient";
}
