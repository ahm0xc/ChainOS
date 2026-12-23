import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, numberOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { shownPriorityOf } from "./input.ts";

const appBase = "https://app.todoist.com/app";

export function taskUrlOf(id: string) {
  return `${appBase}/task/${id}`;
}

export function projectUrlOf(id: string) {
  return `${appBase}/project/${id}`;
}

function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

function dueOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  const date = stringOf(value.date);
  return {
    date,
    hasTime: Boolean(date && date.includes("T")),
    text: stringOf(value.string),
    isRecurring: value.is_recurring === true,
    timeZone: stringOf(value.timezone),
    language: stringOf(value.lang),
  };
}

function durationOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return { amount: numberOf(value.amount), unit: stringOf(value.unit) };
}

export function shapeTask(value: JsonValue | undefined): JsonRecord {
  const task = recordOf(value);
  const id = stringOf(task.id);
  const completedAt = stringOf(task.completed_at);
  return {
    id,
    content: stringOf(task.content) ?? "",
    description: stringOf(task.description) ?? "",
    url: stringOf(task.url) ?? (id ? taskUrlOf(id) : null),
    projectId: stringOf(task.project_id),
    sectionId: stringOf(task.section_id),
    parentId: stringOf(task.parent_id),
    priority: shownPriorityOf(task.priority),
    labels: listOf(task.labels).filter((label) => typeof label === "string"),
    due: dueOf(task.due),
    deadline: isRecord(task.deadline) ? stringOf(task.deadline.date) : null,
    duration: durationOf(task.duration),
    isCompleted: task.checked === true || completedAt !== null,
    completedAt,
    createdAt: stringOf(task.added_at),
    updatedAt: stringOf(task.updated_at),
    creatorId: stringOf(task.added_by_uid),
    assigneeId: stringOf(task.responsible_uid),
    assignerId: stringOf(task.assigned_by_uid),
  };
}

export function shapeProject(value: JsonValue | undefined): JsonRecord {
  const project = recordOf(value);
  const id = stringOf(project.id);
  return {
    id,
    name: stringOf(project.name) ?? "",
    description: stringOf(project.description) ?? "",
    url: id ? projectUrlOf(id) : null,
    color: stringOf(project.color),
    parentId: stringOf(project.parent_id),
    viewStyle: stringOf(project.view_style),
    isInbox: project.inbox_project === true,
    isFavorite: project.is_favorite === true,
    isShared: project.is_shared === true,
    isArchived: project.is_archived === true,
    createdAt: stringOf(project.created_at),
    updatedAt: stringOf(project.updated_at),
  };
}

export function shapeSection(value: JsonValue | undefined): JsonRecord {
  const section = recordOf(value);
  return {
    id: stringOf(section.id),
    name: stringOf(section.name) ?? "",
    projectId: stringOf(section.project_id),
    isArchived: section.is_archived === true,
    createdAt: stringOf(section.added_at),
    updatedAt: stringOf(section.updated_at),
  };
}

function attachmentOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    name: stringOf(value.file_name),
    url: stringOf(value.file_url),
    type: stringOf(value.file_type),
    size: numberOf(value.file_size),
  };
}

export function shapeComment(
  value: JsonValue | undefined,
  target: { taskId?: string | null; projectId?: string | null } = {},
): JsonRecord {
  const comment = recordOf(value);
  const item = recordOf(comment.item);
  const taskId = stringOf(comment.task_id) ?? stringOf(comment.item_id) ?? target.taskId ?? null;
  return {
    id: stringOf(comment.id),
    content: stringOf(comment.content) ?? "",
    taskId,
    projectId:
      stringOf(comment.project_id) ?? stringOf(item.project_id) ?? target.projectId ?? null,
    authorId: stringOf(comment.posted_uid),
    postedAt: stringOf(comment.posted_at),
    attachment: attachmentOf(comment.file_attachment),
  };
}

export function shapeLabel(value: JsonValue | undefined): JsonRecord {
  const label = recordOf(value);
  return {
    id: stringOf(label.id),
    name: stringOf(label.name) ?? "",
    color: stringOf(label.color),
    isFavorite: label.is_favorite === true,
  };
}
