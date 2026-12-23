import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const stateTypeOrder = ["triage", "backlog", "unstarted", "started", "completed", "canceled"];

export const pageInfoFields = "pageInfo { hasNextPage endCursor }";

export const issueFields = `
  id identifier number title description url branchName
  priority priorityLabel estimate dueDate
  createdAt updatedAt startedAt completedAt canceledAt archivedAt
  state { id name type }
  team { id key name }
  assignee { id name email }
  creator { id name email }
  project { id name }
  cycle { id number name }
  parent { id }
  labels(first: 30) { nodes { id name } }
`;

export const commentFields = `
  id body url createdAt updatedAt parentId
  user { id name email }
  issue { id identifier title url }
`;

export const projectFields = `
  id name description url health progress startDate targetDate
  status { name type }
  lead { id name email }
`;

export function personOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return { id: stringOf(value.id), name: stringOf(value.name), email: stringOf(value.email) };
}

function labelNamesOf(value: JsonValue | undefined) {
  const labels = isRecord(value) ? listOf(value.nodes) : listOf(value);
  return labels
    .map((label) => (isRecord(label) ? stringOf(label.name) : null))
    .filter((name) => name !== null);
}

// Reads an issue from the API and from a webhook, which name the same things differently.
export function issueOf(value: JsonValue | undefined): JsonRecord | null {
  if (!isRecord(value)) return null;
  const state = recordOf(value.state);
  const team = recordOf(value.team);
  const project = recordOf(value.project);
  const cycle = recordOf(value.cycle);
  return {
    id: stringOf(value.id),
    identifier: stringOf(value.identifier),
    number: numberOf(value.number),
    title: stringOf(value.title),
    description: stringOf(value.description),
    url: stringOf(value.url),
    branchName: stringOf(value.branchName),
    priority: numberOf(value.priority),
    priorityLabel: stringOf(value.priorityLabel),
    estimate: numberOf(value.estimate),
    dueDate: stringOf(value.dueDate),
    status: state
      ? { id: stringOf(state.id), name: stringOf(state.name), type: stringOf(state.type) }
      : null,
    team: team
      ? { id: stringOf(team.id), key: stringOf(team.key), name: stringOf(team.name) }
      : null,
    assignee: personOf(value.assignee),
    creator: personOf(value.creator),
    project: project ? { id: stringOf(project.id), name: stringOf(project.name) } : null,
    cycle: cycle
      ? { id: stringOf(cycle.id), number: numberOf(cycle.number), name: stringOf(cycle.name) }
      : null,
    parentId: stringOf(recordOf(value.parent)?.id) ?? stringOf(value.parentId),
    labels: labelNamesOf(value.labels),
    createdAt: stringOf(value.createdAt),
    updatedAt: stringOf(value.updatedAt),
    startedAt: stringOf(value.startedAt),
    completedAt: stringOf(value.completedAt),
    canceledAt: stringOf(value.canceledAt),
    archivedAt: stringOf(value.archivedAt),
  };
}

export function requireIssue(value: JsonValue | undefined) {
  const issue = issueOf(value);
  if (!issue) throw new Error("Linear did not return an issue.");
  return issue;
}

export function commentOf(value: JsonValue | undefined, url: string | null = null) {
  if (!isRecord(value)) return null;
  const issue = recordOf(value.issue);
  return {
    id: stringOf(value.id),
    body: stringOf(value.body),
    url: stringOf(value.url) ?? url,
    parentId: stringOf(value.parentId),
    user: personOf(value.user),
    issue: issue
      ? {
          id: stringOf(issue.id),
          identifier: stringOf(issue.identifier),
          title: stringOf(issue.title),
          url: stringOf(issue.url),
        }
      : null,
    createdAt: stringOf(value.createdAt),
    updatedAt: stringOf(value.updatedAt),
  };
}

export function projectOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  const status = recordOf(value.status);
  return {
    id: stringOf(value.id),
    name: stringOf(value.name),
    description: stringOf(value.description),
    url: stringOf(value.url),
    status: stringOf(status?.name),
    statusType: stringOf(status?.type),
    health: stringOf(value.health),
    progress: numberOf(value.progress),
    lead: personOf(value.lead),
    startDate: stringOf(value.startDate),
    targetDate: stringOf(value.targetDate),
  };
}

export function projectUpdateOf(value: JsonValue | undefined) {
  if (!isRecord(value)) throw new Error("Linear did not return a project update.");
  const project = recordOf(value.project);
  return {
    id: stringOf(value.id),
    body: stringOf(value.body),
    health: stringOf(value.health),
    url: stringOf(value.url),
    project: project ? { id: stringOf(project.id), name: stringOf(project.name) } : null,
    user: personOf(value.user),
    createdAt: stringOf(value.createdAt),
  };
}

function statusesOf(value: JsonValue | undefined) {
  const order = (state: JsonRecord) => {
    const index = stateTypeOrder.indexOf(stringOf(state.type) ?? "");
    return (index < 0 ? stateTypeOrder.length : index) * 1e6 + (numberOf(state.position) ?? 0);
  };
  return listOf(recordOf(value)?.nodes)
    .filter(isRecord)
    .sort((first, second) => order(first) - order(second))
    .map((state) => ({
      id: stringOf(state.id),
      name: stringOf(state.name),
      type: stringOf(state.type),
    }));
}

export function teamOf(value: JsonValue): JsonValue {
  if (!isRecord(value)) return null;
  return {
    id: stringOf(value.id),
    key: stringOf(value.key),
    name: stringOf(value.name),
    description: stringOf(value.description),
    statuses: statusesOf(value.states),
  };
}

export function userOf(value: JsonValue): JsonValue {
  if (!isRecord(value)) return null;
  return {
    id: stringOf(value.id),
    name: stringOf(value.name),
    displayName: stringOf(value.displayName),
    email: stringOf(value.email),
    isActive: value.active === true,
    isAdmin: value.admin === true,
    isGuest: value.guest === true,
    url: stringOf(value.url),
  };
}

export function labelOf(value: JsonValue): JsonValue {
  if (!isRecord(value)) return null;
  return {
    id: stringOf(value.id),
    name: stringOf(value.name),
    color: stringOf(value.color),
    description: stringOf(value.description),
    team: stringOf(recordOf(value.team)?.key),
    group: stringOf(recordOf(value.parent)?.name),
    isGroup: value.isGroup === true,
  };
}

export function attachmentOf(value: JsonValue | undefined) {
  if (!isRecord(value)) throw new Error("Linear did not return a link.");
  return {
    id: stringOf(value.id),
    title: stringOf(value.title),
    subtitle: stringOf(value.subtitle),
    url: stringOf(value.url),
  };
}
