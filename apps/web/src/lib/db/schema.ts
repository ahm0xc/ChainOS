import type { StepAttempt, ToolApproval, WaitRequest } from "@repo/engine";
import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

import { billingIntervals, planIds } from "../billing/plans";
import { templateCategories } from "../templates/categories";
import type { TemplateCategory } from "../templates/categories";
import type { TemplateRequirementNotes, TemplateRequirements } from "../templates/sanitize";
import { user } from "./auth-schema";

export * from "./auth-schema";

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

function createdAt() {
  return integer("created_at", { mode: "timestamp_ms" }).default(now).notNull();
}

function updatedAt() {
  return integer("updated_at", { mode: "timestamp_ms" })
    .default(now)
    .$onUpdate(() => new Date())
    .notNull();
}

export type TriggerActivation = {
  nodeType: string;
  config: Record<string, JsonValue>;
  installedPluginId: string | null;
  state: JsonValue;
  sealedState?: string;
};

export type PollCursor = {
  key: string;
  state: JsonValue;
  error: string | null;
};

export const runTriggers = [
  "manual",
  "webhook",
  "schedule",
  "workflow",
  "mcp",
  "api",
  "form",
  "poll",
  "error",
] as const;
export const runStatuses = [
  "queued",
  "running",
  "waiting",
  "success",
  "error",
  "canceled",
] as const;
export const stepStatuses = ["success", "error"] as const;

export type RunTrigger = (typeof runTriggers)[number];
export type RunStatus = (typeof runStatuses)[number];
export type RunError = { message: string; nodeId: string | null };

export const project = sqliteTable(
  "project",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    // Empty until the owner first opens the project in a browser, which is where their time zone is known.
    timezone: text("timezone"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("project_owner_slug_idx")
      .on(table.ownerId, table.slug)
      .where(sql`${table.deletedAt} is null`),
    index("project_owner_idx").on(table.ownerId),
  ],
);

export const workflow = sqliteTable(
  "workflow",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    draftGraph: text("draft_graph", { mode: "json" }).$type<WorkflowGraph>().notNull(),
    draftRevision: integer("draft_revision").default(0).notNull(),
    publishedSnapshotId: text("published_snapshot_id").references(
      (): AnySQLiteColumn => workflowSnapshot.id,
      { onDelete: "set null" },
    ),
    isActive: integer("is_active", { mode: "boolean" }).default(false).notNull(),
    errorWorkflowId: text("error_workflow_id").references((): AnySQLiteColumn => workflow.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("workflow_project_updated_idx").on(table.projectId, table.updatedAt)],
);

export const workflowSnapshot = sqliteTable(
  "workflow_snapshot",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflow.id, { onDelete: "cascade" }),
    hash: text("hash").notNull(),
    graph: text("graph", { mode: "json" }).$type<WorkflowGraph>().notNull(),
    version: integer("version"),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("workflow_snapshot_workflow_hash_idx").on(table.workflowId, table.hash)],
);

export const workflowTrigger = sqliteTable(
  "workflow_trigger",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflow.id, { onDelete: "cascade" }),
    nodeId: text("node_id").notNull(),
    type: text("type", { enum: ["webhook", "form"] }).notNull(),
    token: text("token").notNull().unique(),
    activation: text("activation", { mode: "json" }).$type<TriggerActivation>(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("workflow_trigger_workflow_node_idx").on(table.workflowId, table.nodeId)],
);

export const workflowSchedule = sqliteTable(
  "workflow_schedule",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflow.id, { onDelete: "cascade" }),
    nodeId: text("node_id").notNull(),
    cron: text("cron").notNull(),
    timezone: text("timezone").notNull(),
    nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }).notNull(),
    lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
    poll: text("poll", { mode: "json" }).$type<PollCursor>(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("workflow_schedule_workflow_node_idx").on(table.workflowId, table.nodeId),
    index("workflow_schedule_next_run_idx").on(table.nextRunAt),
  ],
);

export const run = sqliteTable(
  "run",
  {
    id: text("id").primaryKey(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflow.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    snapshotId: text("snapshot_id")
      .notNull()
      .references(() => workflowSnapshot.id, { onDelete: "cascade" }),
    trigger: text("trigger", { enum: runTriggers }).notNull(),
    triggerNodeId: text("trigger_node_id").notNull(),
    parentRunId: text("parent_run_id").references((): AnySQLiteColumn => run.id, {
      onDelete: "set null",
    }),
    sourceRunId: text("source_run_id").references((): AnySQLiteColumn => run.id, {
      onDelete: "set null",
    }),
    status: text("status", { enum: runStatuses }).default("queued").notNull(),
    input: text("input", { mode: "json" }).$type<JsonValue>(),
    error: text("error", { mode: "json" }).$type<RunError>(),
    createdAt: createdAt(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
    waitUntil: integer("wait_until", { mode: "timestamp_ms" }),
    outcomeEncrypted: text("outcome_encrypted"),
  },
  (table) => [
    index("run_workflow_idx").on(table.workflowId, table.id),
    index("run_project_idx").on(table.projectId, table.id),
    index("run_unfinished_idx")
      .on(table.status, table.id)
      .where(sql`${table.status} in ('queued', 'running')`),
    index("run_waiting_idx")
      .on(table.waitUntil)
      .where(sql`${table.status} = 'waiting'`),
    index("run_parent_idx").on(table.parentRunId),
    index("run_source_idx").on(table.sourceRunId),
    index("run_snapshot_idx").on(table.snapshotId),
  ],
);

export const runCheckpoint = sqliteTable("run_checkpoint", {
  runId: text("run_id")
    .primaryKey()
    .references(() => run.id, { onDelete: "cascade" }),
  nodeId: text("node_id").notNull(),
  wait: text("wait", { mode: "json" }).$type<WaitRequest>().notNull(),
  stateEncrypted: text("state_encrypted").notNull(),
  payload: text("payload", { mode: "json" }).$type<JsonValue>(),
  createdAt: createdAt(),
});

export const runStep = sqliteTable(
  "run_step",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => run.id, { onDelete: "cascade" }),
    nodeId: text("node_id").notNull(),
    seq: integer("seq").notNull(),
    status: text("status", { enum: stepStatuses }).notNull(),
    input: text("input", { mode: "json" }).$type<JsonValue>(),
    output: text("output", { mode: "json" }).$type<JsonValue>(),
    error: text("error"),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }).notNull(),
    approval: text("approval", { mode: "json" }).$type<ToolApproval>(),
    attempts: text("attempts", { mode: "json" }).$type<StepAttempt[]>(),
  },
  (table) => [index("run_step_run_seq_idx").on(table.runId, table.seq)],
);

export const secret = sqliteTable(
  "secret",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    valueEncrypted: text("value_encrypted").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("secret_project_name_idx").on(table.projectId, table.name)],
);

export const installedPlugin = sqliteTable(
  "installed_plugin",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    plugin: text("plugin").notNull(),
    type: text("type").notNull(),
    name: text("name").notNull(),
    valuesEncrypted: text("values_encrypted").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("installed_plugin_project_name_idx").on(table.projectId, table.name)],
);

export const storageEntry = sqliteTable(
  "storage_entry",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value", { mode: "json" }).$type<JsonValue>(),
    updatedAt: updatedAt(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.key] })],
);

export const userSettings = sqliteTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  runRetentionDays: integer("run_retention_days").default(14).notNull(),
  maxRunsPerWorkflow: integer("max_runs_per_workflow").default(500).notNull(),
  stepPayloadLimitKb: integer("step_payload_limit_kb").default(64).notNull(),
  trashRetentionDays: integer("trash_retention_days").default(30).notNull(),
  mcpActivityLog: integer("mcp_activity_log", { mode: "boolean" }).default(true).notNull(),
  failureEmails: integer("failure_emails", { mode: "boolean" }).default(true).notNull(),
  updatedAt: updatedAt(),
});

export const failureIncident = sqliteTable(
  "failure_incident",
  {
    workflowId: text("workflow_id")
      .primaryKey()
      .references(() => workflow.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastRunId: text("last_run_id").notNull(),
    openedAt: integer("opened_at", { mode: "timestamp_ms" }).notNull(),
    alertedAt: integer("alerted_at", { mode: "timestamp_ms" }),
    lastEmailAt: integer("last_email_at", { mode: "timestamp_ms" }),
    remindersSent: integer("reminders_sent").default(0).notNull(),
    failuresSinceEmail: integer("failures_since_email").default(0).notNull(),
  },
  (table) => [index("failure_incident_user_idx").on(table.userId)],
);

export const failureAlertWindow = sqliteTable("failure_alert_window", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  emailsSent: integer("emails_sent").default(0).notNull(),
});

export const billingAccount = sqliteTable("billing_account", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  plan: text("plan", { enum: planIds }).default("free").notNull(),
  interval: text("interval", { enum: billingIntervals }),
  polarSubscriptionId: text("polar_subscription_id"),
  subscriptionStatus: text("subscription_status"),
  currentPeriodEnd: integer("current_period_end", { mode: "timestamp_ms" }),
  syncedAt: integer("synced_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const billingUsage = sqliteTable(
  "billing_usage",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    period: text("period").notNull(),
    runs: integer("runs").default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.period] })],
);

export const billingUsageEvent = sqliteTable(
  "billing_usage_event",
  {
    runId: text("run_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [index("billing_usage_event_created_idx").on(table.createdAt)],
);

export const assistantRoles = ["user", "assistant", "tool"] as const;

export type AssistantRole = (typeof assistantRoles)[number];

export const assistantToolStatuses = ["success", "error", "denied"] as const;

export type AssistantToolStatus = (typeof assistantToolStatuses)[number];

export type AssistantToolCall = { id: string; name: string; arguments: string };

export type AssistantContextItem = {
  kind: "project" | "workflow" | "run" | "template";
  id: string;
  label: string;
};

export const assistantConversation = sqliteTable(
  "assistant_conversation",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("assistant_conversation_user_idx").on(table.userId, table.updatedAt)],
);

export const assistantMessage = sqliteTable(
  "assistant_message",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => assistantConversation.id, { onDelete: "cascade" }),
    role: text("role", { enum: assistantRoles }).notNull(),
    content: text("content").default("").notNull(),
    toolCalls: text("tool_calls", { mode: "json" }).$type<AssistantToolCall[]>(),
    toolCallId: text("tool_call_id"),
    toolStatus: text("tool_status", { enum: assistantToolStatuses }),
    context: text("context", { mode: "json" }).$type<AssistantContextItem[]>(),
    createdAt: createdAt(),
  },
  (table) => [index("assistant_message_conversation_idx").on(table.conversationId, table.id)],
);

export const assistantUsage = sqliteTable(
  "assistant_usage",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    messages: integer("messages").default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.day] })],
);

export const templateReviewStatuses = ["none", "pending", "approved", "rejected"] as const;

export type TemplateReviewStatus = (typeof templateReviewStatuses)[number];

export { templateCategories };
export type { TemplateCategory };

export const template = sqliteTable(
  "template",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workflowId: text("workflow_id").references(() => workflow.id, { onDelete: "set null" }),
    token: text("token").notNull().unique(),
    name: text("name").notNull(),
    summary: text("summary").notNull(),
    description: text("description").default("").notNull(),
    category: text("category"),
    creatorName: text("creator_name").notNull(),
    requirementNotes: text("requirement_notes", { mode: "json" })
      .$type<TemplateRequirementNotes>()
      .notNull(),
    isShared: integer("is_shared", { mode: "boolean" }).default(true).notNull(),
    wantsListing: integer("wants_listing", { mode: "boolean" }).default(false).notNull(),
    importCount: integer("import_count").default(0).notNull(),
    listedVersionId: text("listed_version_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("template_workflow_idx")
      .on(table.workflowId)
      .where(sql`${table.workflowId} is not null`),
    index("template_owner_idx").on(table.ownerId),
    index("template_directory_idx").on(table.isShared, table.wantsListing, table.id),
  ],
);

export const templateVersion = sqliteTable(
  "template_version",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id")
      .notNull()
      .references(() => template.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    graph: text("graph", { mode: "json" }).$type<WorkflowGraph>().notNull(),
    requirements: text("requirements", { mode: "json" }).$type<TemplateRequirements>().notNull(),
    name: text("name").notNull(),
    summary: text("summary").notNull(),
    description: text("description").default("").notNull(),
    category: text("category"),
    creatorName: text("creator_name").notNull(),
    requirementNotes: text("requirement_notes", { mode: "json" })
      .$type<TemplateRequirementNotes>()
      .notNull(),
    sourceHash: text("source_hash").notNull(),
    reviewStatus: text("review_status", { enum: templateReviewStatuses }).default("none").notNull(),
    reviewNote: text("review_note"),
    reviewEmailedAt: integer("review_emailed_at", { mode: "timestamp_ms" }),
    reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("template_version_template_version_idx").on(table.templateId, table.version),
    index("template_version_pending_idx")
      .on(table.reviewStatus, table.createdAt)
      .where(sql`${table.reviewStatus} = 'pending'`),
  ],
);

export const mcpActivityStatuses = ["success", "error"] as const;

export type McpActivityStatus = (typeof mcpActivityStatuses)[number];

export const mcpActivity = sqliteTable(
  "mcp_activity",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    tool: text("tool").notNull(),
    projectId: text("project_id").references(() => project.id, {
      onDelete: "set null",
    }),
    status: text("status", { enum: mcpActivityStatuses }).notNull(),
    error: text("error"),
    arguments: text("arguments", { mode: "json" }).$type<JsonValue>(),
    durationMs: integer("duration_ms").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("mcp_activity_user_idx").on(table.userId, table.id),
    index("mcp_activity_client_idx").on(table.userId, table.clientId, table.id),
  ],
);

export const apiKey = sqliteTable(
  "api_key",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull(),
    preview: text("preview").notNull(),
    scopes: text("scopes", { mode: "json" }).$type<string[]>().notNull(),
    projectIds: text("project_ids", { mode: "json" }).$type<string[]>(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("api_key_hash_idx").on(table.keyHash),
    index("api_key_user_idx").on(table.userId, table.id),
  ],
);
