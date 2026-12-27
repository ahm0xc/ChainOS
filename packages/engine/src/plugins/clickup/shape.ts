import type { JsonValue } from "../../graph.ts";
import { idTextOf, isRecord, listOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

// ClickUp writes every date as Unix milliseconds, in text.
export function isoOf(value: JsonValue | undefined) {
  const time = typeof value === "number" ? value : Number(stringOf(value) ?? Number.NaN);
  if (!Number.isFinite(time) || time <= 0) return null;
  return new Date(time).toISOString();
}

function wholeOf(value: JsonValue | undefined) {
  const number = typeof value === "number" ? value : Number(stringOf(value) ?? Number.NaN);
  return Number.isFinite(number) ? number : null;
}

export function shapeUser(value: JsonValue | undefined): JsonRecord | null {
  if (!isRecord(value)) return null;
  const user = isRecord(value.user) ? value.user : value;
  return {
    id: idTextOf(user.id),
    name: stringOf(user.username),
    email: stringOf(user.email),
    initials: stringOf(user.initials),
    color: stringOf(user.color),
    avatarUrl: stringOf(user.profilePicture),
  };
}

function usersOf(value: JsonValue | undefined) {
  return listOf(value)
    .map(shapeUser)
    .filter((user) => user !== null);
}

function statusOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    name: stringOf(value.status),
    type: stringOf(value.type),
    color: stringOf(value.color),
  };
}

function optionNameOf(field: JsonRecord, value: JsonValue, key: "name" | "label") {
  const options = listOf(recordOf(field.type_config).options).filter(isRecord);
  const found = options.find(
    (option) => option.id === value || (typeof value === "number" && option.orderindex === value),
  );
  return found ? stringOf(found[key]) : null;
}

// A dropdown holds the position or the ID of its option and a labels field the IDs of its
// labels, so both are given by name. Dates become ISO times and people a list of users.
function fieldValueOf(field: JsonRecord): JsonValue {
  const value = field.value;
  if (value === undefined || value === null) return null;
  const type = stringOf(field.type);
  if (type === "drop_down") return optionNameOf(field, value, "name") ?? value;
  if (type === "labels") {
    return listOf(value).map((item) => optionNameOf(field, item, "label") ?? item);
  }
  if (type === "date") return isoOf(value) ?? value;
  if (type === "number" || type === "currency" || type === "emoji") return wholeOf(value) ?? value;
  if (type === "checkbox") return value === true || value === "true";
  if (type === "users") return usersOf(value);
  if (type === "tasks") return listOf(value).map((item) => idTextOf(recordOf(item).id) ?? item);
  return value;
}

export function shapeField(value: JsonValue | undefined): JsonRecord {
  const field = recordOf(value);
  const options = listOf(recordOf(field.type_config).options).filter(isRecord);
  return {
    id: stringOf(field.id),
    name: stringOf(field.name) ?? "",
    type: stringOf(field.type),
    isRequired: field.required === true,
    options: options.map((option) => ({
      id: stringOf(option.id),
      name: stringOf(option.name) ?? stringOf(option.label),
      color: stringOf(option.color),
    })),
    createdAt: isoOf(field.date_created),
  };
}

function taskFieldOf(value: JsonValue): JsonRecord {
  const field = recordOf(value);
  return {
    id: stringOf(field.id),
    name: stringOf(field.name) ?? "",
    type: stringOf(field.type),
    value: fieldValueOf(field),
  };
}

function fieldsByName(fields: JsonRecord[]) {
  const values: JsonRecord = {};
  for (const field of fields) {
    const name = stringOf(field.name);
    if (name && !Object.hasOwn(values, name)) values[name] = field.value ?? null;
  }
  return values;
}

export function shapeTask(value: JsonValue | undefined): JsonRecord {
  const task = recordOf(value);
  const priority = recordOf(task.priority);
  const customFields = listOf(task.custom_fields).map(taskFieldOf);
  const estimate = wholeOf(task.time_estimate);
  const spent = wholeOf(task.time_spent);
  return {
    id: stringOf(task.id),
    customId: stringOf(task.custom_id),
    name: stringOf(task.name) ?? "",
    description: stringOf(task.text_content) ?? stringOf(task.description) ?? "",
    markdownDescription: stringOf(task.markdown_description),
    url: stringOf(task.url),
    status: statusOf(task.status),
    priority: stringOf(priority.priority),
    isClosed: recordOf(task.status).type === "closed" || isoOf(task.date_closed) !== null,
    isArchived: task.archived === true,
    assignees: usersOf(task.assignees),
    creator: shapeUser(task.creator),
    tags: listOf(task.tags)
      .map((tag) => stringOf(recordOf(tag).name))
      .filter((name) => name !== null),
    dueDate: isoOf(task.due_date),
    startDate: isoOf(task.start_date),
    createdAt: isoOf(task.date_created),
    updatedAt: isoOf(task.date_updated),
    closedAt: isoOf(task.date_closed),
    doneAt: isoOf(task.date_done),
    timeEstimateMinutes: estimate === null ? null : estimate / 60_000,
    timeSpentMinutes: spent === null ? null : spent / 60_000,
    points: numberOf(task.points),
    parentId: stringOf(task.parent),
    listId: idTextOf(recordOf(task.list).id),
    listName: stringOf(recordOf(task.list).name),
    folderId: idTextOf(recordOf(task.folder).id),
    spaceId: idTextOf(recordOf(task.space).id),
    workspaceId: idTextOf(task.team_id),
    customFields,
    fields: fieldsByName(customFields),
    subtaskIds: listOf(task.subtasks)
      .map((subtask) => stringOf(recordOf(subtask).id))
      .filter((id) => id !== null),
  };
}

export function shapeWorkspace(value: JsonValue | undefined): JsonRecord {
  const team = recordOf(value);
  return {
    id: idTextOf(team.id),
    name: stringOf(team.name) ?? "",
    color: stringOf(team.color),
    avatarUrl: stringOf(team.avatar),
    memberCount: listOf(team.members).length,
  };
}

export function shapeMember(value: JsonValue | undefined, workspaceId: string | null): JsonRecord {
  const member = recordOf(value);
  const user = recordOf(member.user);
  return {
    ...shapeUser(member),
    role: numberOf(user.role),
    workspaceId,
  };
}

function statusesOf(value: JsonValue | undefined) {
  return listOf(value).map((status) => {
    const item = recordOf(status);
    return {
      name: stringOf(item.status),
      type: stringOf(item.type),
      color: stringOf(item.color),
    };
  });
}

export function shapeSpace(value: JsonValue | undefined): JsonRecord {
  const space = recordOf(value);
  return {
    id: idTextOf(space.id),
    name: stringOf(space.name) ?? "",
    isPrivate: space.private === true,
    isArchived: space.archived === true,
    color: stringOf(space.color),
    statuses: statusesOf(space.statuses),
  };
}

export function shapeList(value: JsonValue | undefined): JsonRecord {
  const list = recordOf(value);
  const folder = recordOf(list.folder);
  return {
    id: idTextOf(list.id),
    name: stringOf(list.name) ?? "",
    description: stringOf(list.content) ?? "",
    taskCount: wholeOf(list.task_count),
    folderId: folder.hidden === true ? null : idTextOf(folder.id),
    folderName: folder.hidden === true ? null : stringOf(folder.name),
    spaceId: idTextOf(recordOf(list.space).id),
    spaceName: stringOf(recordOf(list.space).name),
    isArchived: list.archived === true,
    dueDate: isoOf(list.due_date),
    startDate: isoOf(list.start_date),
    statuses: statusesOf(list.statuses),
  };
}

export function shapeFolder(value: JsonValue | undefined): JsonRecord {
  const folder = recordOf(value);
  return {
    id: idTextOf(folder.id),
    name: stringOf(folder.name) ?? "",
    isHidden: folder.hidden === true,
    isArchived: folder.archived === true,
    taskCount: wholeOf(folder.task_count),
    spaceId: idTextOf(recordOf(folder.space).id),
    spaceName: stringOf(recordOf(folder.space).name),
    lists: listOf(folder.lists).map((list) => ({
      id: idTextOf(recordOf(list).id),
      name: stringOf(recordOf(list).name) ?? "",
    })),
  };
}

function commentTextOf(comment: JsonRecord) {
  const text = stringOf(comment.comment_text) ?? stringOf(comment.text_content);
  if (text !== null) return text;
  return listOf(comment.comment)
    .map((part) => stringOf(recordOf(part).text) ?? "")
    .join("");
}

export function shapeComment(value: JsonValue | undefined, taskId: string | null): JsonRecord {
  const comment = recordOf(value);
  return {
    id: idTextOf(comment.id),
    text: commentTextOf(comment).replace(/\n$/, ""),
    taskId: taskId ?? stringOf(comment.parent),
    author: shapeUser(comment.user),
    assignee: shapeUser(comment.assignee),
    isResolved: comment.resolved === true,
    replyCount: wholeOf(comment.reply_count) ?? 0,
    postedAt: isoOf(comment.date),
  };
}
