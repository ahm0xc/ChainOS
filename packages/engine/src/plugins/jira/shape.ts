import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { plainTextOf } from "./document.ts";

export const issueFieldNames = [
  "summary",
  "description",
  "issuetype",
  "status",
  "priority",
  "project",
  "assignee",
  "reporter",
  "creator",
  "labels",
  "components",
  "fixVersions",
  "parent",
  "duedate",
  "resolution",
  "created",
  "updated",
  "resolutiondate",
];

const knownFields = new Set(issueFieldNames);

function originOf(value: JsonValue | undefined) {
  const link = stringOf(value);
  if (!link) return null;
  try {
    return new URL(link).origin;
  } catch {
    return null;
  }
}

function idOf(value: JsonValue | undefined) {
  if (typeof value === "number") return String(value);
  return stringOf(value);
}

function namesOf(value: JsonValue | undefined) {
  return listOf(value)
    .map((item) => (isRecord(item) ? stringOf(item.name) : stringOf(item)))
    .filter((name) => name !== null);
}

export function personOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    accountId: stringOf(value.accountId),
    name: stringOf(value.displayName),
    email: stringOf(value.emailAddress),
  };
}

export function userOf(value: JsonValue | undefined): JsonRecord {
  const user = recordOf(value);
  return {
    accountId: stringOf(user?.accountId),
    name: stringOf(user?.displayName),
    email: stringOf(user?.emailAddress),
    type: stringOf(user?.accountType),
    isActive: user?.active === true,
    timeZone: stringOf(user?.timeZone),
    avatarUrl: stringOf(recordOf(user?.avatarUrls)?.["48x48"]),
  };
}

function statusOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    id: idOf(value.id),
    name: stringOf(value.name),
    category: stringOf(recordOf(value.statusCategory)?.key),
  };
}

function issueTypeOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return { id: idOf(value.id), name: stringOf(value.name), isSubtask: value.subtask === true };
}

function customFieldsOf(fields: JsonRecord | null) {
  return Object.fromEntries(
    Object.entries(fields ?? {}).filter(([name, item]) => !knownFields.has(name) && item !== null),
  );
}

// Reads an issue from the API and from a webhook, which sends rich text as plain text.
export function issueOf(value: JsonValue | undefined, baseUrl?: string): JsonRecord | null {
  if (!isRecord(value)) return null;
  const fields = recordOf(value.fields);
  const key = stringOf(value.key);
  const base = baseUrl ?? originOf(value.self);
  const priority = recordOf(fields?.priority);
  const project = recordOf(fields?.project);
  return {
    id: idOf(value.id),
    key,
    url: base && key ? `${base}/browse/${key}` : null,
    summary: stringOf(fields?.summary),
    description: plainTextOf(fields?.description),
    type: issueTypeOf(fields?.issuetype),
    status: statusOf(fields?.status),
    priority: priority ? { id: idOf(priority.id), name: stringOf(priority.name) } : null,
    project: project
      ? { id: idOf(project.id), key: stringOf(project.key), name: stringOf(project.name) }
      : null,
    assignee: personOf(fields?.assignee),
    reporter: personOf(fields?.reporter),
    creator: personOf(fields?.creator),
    labels: namesOf(fields?.labels),
    components: namesOf(fields?.components),
    fixVersions: namesOf(fields?.fixVersions),
    parentKey: stringOf(recordOf(fields?.parent)?.key),
    dueDate: stringOf(fields?.duedate),
    resolution: stringOf(recordOf(fields?.resolution)?.name),
    createdAt: stringOf(fields?.created),
    updatedAt: stringOf(fields?.updated),
    resolvedAt: stringOf(fields?.resolutiondate),
    fields: customFieldsOf(fields),
  };
}

export function requireIssue(value: JsonValue | undefined, baseUrl?: string) {
  const issue = issueOf(value, baseUrl);
  if (!issue?.key) throw new Error("Jira did not return the issue.");
  return issue;
}

export function commentOf(
  value: JsonValue | undefined,
  issueKey: string | null,
  baseUrl?: string,
): JsonRecord | null {
  if (!isRecord(value)) return null;
  const id = idOf(value.id);
  const base = baseUrl ?? originOf(value.self);
  return {
    id,
    body: plainTextOf(value.body),
    url: base && issueKey && id ? `${base}/browse/${issueKey}?focusedCommentId=${id}` : null,
    issueKey,
    author: personOf(value.author),
    updatedBy: personOf(value.updateAuthor),
    isInternal: value.jsdPublic === false,
    createdAt: stringOf(value.created),
    updatedAt: stringOf(value.updated),
  };
}

export function transitionOf(value: JsonValue | undefined): JsonRecord {
  const transition = recordOf(value);
  return {
    id: idOf(transition?.id),
    name: stringOf(transition?.name),
    status: statusOf(transition?.to),
  };
}

export function projectOf(value: JsonValue | undefined, baseUrl: string): JsonRecord {
  const project = recordOf(value);
  const key = stringOf(project?.key);
  return {
    id: idOf(project?.id),
    key,
    name: stringOf(project?.name),
    description: stringOf(project?.description) || null,
    type: stringOf(project?.projectTypeKey),
    style: stringOf(project?.style),
    isPrivate: project?.isPrivate === true,
    lead: personOf(project?.lead),
    url: key ? `${baseUrl}/browse/${key}` : null,
    issueTypes: listOf(project?.issueTypes).map(issueTypeOf),
  };
}
