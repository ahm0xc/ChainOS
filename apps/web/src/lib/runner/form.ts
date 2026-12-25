import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { coreConfigSchemas } from "@repo/engine/plugins";
import { nodeOf } from "@repo/engine/registry";
import { eq } from "drizzle-orm";

import { env } from "~/env";
import { isRunLimitError } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import { project, workflow, workflowSnapshot, workflowTrigger } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";

import { hasTestListener, takeTestListener } from "./held-requests";
import { enqueueIfRoom, hasQueueRoom } from "./queue";
import { upsertSnapshot } from "./snapshots";

export const formFieldTypes = [
  "text",
  "email",
  "number",
  "textarea",
  "select",
  "checkbox",
] as const;

export type FormFieldType = (typeof formFieldTypes)[number];

export type FormField = {
  id: string;
  label: string;
  name: string;
  type: FormFieldType;
  required: boolean;
  placeholder: string;
  options: string[];
};

export type FormPage = {
  title: string;
  description: string;
  fields: FormField[];
  completionTitle: string;
  completionMessage: string;
  redirectUrl: string;
};

export type SubmitOutcome =
  | {
      ok: true;
      completionTitle: string;
      completionMessage: string;
      redirectUrl: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      fieldErrors: Record<string, string>;
    };

type FormFound = {
  workflowId: string;
  projectId: string;
  nodeId: string;
  isActive: boolean;
  publishedSnapshotId: string | null;
  draftGraph: WorkflowGraph;
  title: string;
  description: string;
  fields: FormField[];
  completionTitle: string;
  completionMessage: string;
  redirectUrl: string;
};

const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const reservedFieldNames = new Set(["__proto__", "constructor"]);

function safeRedirectUrl(value: string) {
  const url = value.trim();
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? url : "";
  } catch {
    return "";
  }
}

export function fieldsOf(config: { fields: FormField[] }): FormField[] {
  return config.fields
    .map((field) => ({ ...field, name: field.name.trim() }))
    .filter((field) => field.name.length > 0 && !reservedFieldNames.has(field.name));
}

async function formOf(token: string, mode: "live" | "test"): Promise<FormFound | null> {
  if (mode === "test" && !hasTestListener(token)) return null;

  const [found] = await db
    .select({
      nodeId: workflowTrigger.nodeId,
      workflowId: workflow.id,
      projectId: workflow.projectId,
      isActive: workflow.isActive,
      draftGraph: workflow.draftGraph,
      publishedSnapshotId: workflow.publishedSnapshotId,
      workflowDeletedAt: workflow.deletedAt,
      projectDeletedAt: project.deletedAt,
    })
    .from(workflowTrigger)
    .innerJoin(workflow, eq(workflow.id, workflowTrigger.workflowId))
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(eq(workflowTrigger.token, token));
  if (!found || found.workflowDeletedAt || found.projectDeletedAt) return null;

  let graph: WorkflowGraph = found.draftGraph;
  if (mode === "live") {
    if (!found.isActive || !found.publishedSnapshotId) return null;
    const [snapshot] = await db
      .select({ graph: workflowSnapshot.graph })
      .from(workflowSnapshot)
      .where(eq(workflowSnapshot.id, found.publishedSnapshotId));
    if (!snapshot) return null;
    graph = snapshot.graph;
  }

  const node = graph.nodes.find((item) => item.id === found.nodeId);
  const definition = node ? nodeOf(node.type) : null;
  if (!node || !definition || definition.trigger?.kind !== "form") return null;
  const config = coreConfigSchemas.form_trigger.parse(node.config);

  return {
    workflowId: found.workflowId,
    projectId: found.projectId,
    nodeId: node.id,
    isActive: found.isActive,
    publishedSnapshotId: found.publishedSnapshotId,
    draftGraph: found.draftGraph,
    title: config.title.trim() || "Submit a response",
    description: config.description,
    fields: fieldsOf(config),
    completionTitle: config.completionTitle.trim() || "Thank you",
    completionMessage: config.completionMessage,
    redirectUrl: safeRedirectUrl(config.redirectUrl),
  };
}

export async function formPageOf(token: string, mode: "live" | "test"): Promise<FormPage | null> {
  const found = await formOf(token, mode);
  if (!found) return null;
  return {
    title: found.title,
    description: found.description,
    fields: found.fields,
    completionTitle: found.completionTitle,
    completionMessage: found.completionMessage,
    redirectUrl: found.redirectUrl,
  };
}

function missingError(field: FormField) {
  return `${field.label.trim() || field.name} is required.`;
}

export function valuesPayload(
  fields: FormField[],
  values: Record<string, unknown>,
  fieldErrors: Record<string, string>,
): Record<string, JsonValue> | null {
  const payload: Record<string, JsonValue> = {};
  for (const field of fields) {
    const raw = Object.hasOwn(values, field.name) ? values[field.name] : undefined;
    if (field.type === "checkbox") {
      const checked = raw === true || raw === "true" || raw === "on";
      if (field.required && !checked) fieldErrors[field.name] = missingError(field);
      payload[field.name] = checked;
      continue;
    }
    const text =
      typeof raw === "string" ? raw.trim() : raw === undefined || raw === null ? "" : String(raw);
    if (!text) {
      if (field.required) fieldErrors[field.name] = missingError(field);
      payload[field.name] = "";
      continue;
    }
    if (field.type === "email" && !emailPattern.test(text)) {
      fieldErrors[field.name] = `Enter an email address for ${field.label.trim() || field.name}.`;
      payload[field.name] = text;
      continue;
    }
    if (field.type === "number") {
      const number = Number(text);
      if (!Number.isFinite(number)) {
        fieldErrors[field.name] = `Enter a number for ${field.label.trim() || field.name}.`;
        payload[field.name] = text;
        continue;
      }
      payload[field.name] = number;
      continue;
    }
    const options = field.options.map((option) => option.trim());
    if (field.type === "select" && options.length > 0 && !options.includes(text)) {
      fieldErrors[field.name] =
        `Choose one of the options for ${field.label.trim() || field.name}.`;
    }
    payload[field.name] = text;
  }
  return Object.keys(fieldErrors).length > 0 ? null : payload;
}

export async function submitForm(
  token: string,
  mode: "live" | "test",
  values: Record<string, unknown>,
): Promise<SubmitOutcome> {
  const found = await formOf(token, mode);
  if (!found) {
    return {
      ok: false,
      status: 404,
      error: "There is no form at this address.",
      fieldErrors: {},
    };
  }

  if (JSON.stringify(values).length > env.WEBHOOK_BODY_LIMIT_KB * 1024) {
    return {
      ok: false,
      status: 413,
      error: `The submission is larger than ${env.WEBHOOK_BODY_LIMIT_KB} KB.`,
      fieldErrors: {},
    };
  }

  const fieldErrors: Record<string, string> = {};
  const payload = valuesPayload(found.fields, values, fieldErrors);
  if (!payload) {
    return { ok: false, status: 400, error: "Some fields need a value.", fieldErrors };
  }

  const queueFull: SubmitOutcome = {
    ok: false,
    status: 429,
    error: "Too many submissions are waiting for this workflow. Try again shortly.",
    fieldErrors: {},
  };
  if (!(await hasQueueRoom(found.workflowId))) return queueFull;

  const testListener = mode === "test" ? takeTestListener(token) : null;
  if (mode === "test" && !testListener) {
    return {
      ok: false,
      status: 404,
      error: "There is no form at this address.",
      fieldErrors: {},
    };
  }

  const snapshotId =
    mode === "test"
      ? (await upsertSnapshot(found.workflowId, found.draftGraph)).id
      : (found.publishedSnapshotId as string);

  const runId = uuidv7();
  try {
    const queued = await enqueueIfRoom(runId, {
      workflowId: found.workflowId,
      projectId: found.projectId,
      snapshotId,
      trigger: "form",
      triggerNodeId: found.nodeId,
      input: payload,
    });
    if (!queued) {
      testListener?.("");
      return queueFull;
    }
  } catch (error) {
    if (!isRunLimitError(error)) throw error;
    testListener?.("");
    return { ok: false, status: 429, error: error.message, fieldErrors: {} };
  }
  testListener?.(runId);

  return {
    ok: true,
    completionTitle: found.completionTitle,
    completionMessage: found.completionMessage,
    redirectUrl: found.redirectUrl,
  };
}
