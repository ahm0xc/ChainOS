import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { savedSecretOf } from "../webhook-secret.ts";
import { authorizationOf } from "./api.ts";
import {
  apiHost,
  callClickup,
  idTextOf,
  isRecord,
  listOf,
  listTasks,
  maxListResults,
  pathOf,
  recordOf,
  stringOf,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  commentIdOf,
  dateChangeOf,
  estimateOf,
  fieldNamed,
  fieldValueOf,
  isBlank,
  jsonOf,
  limitOf,
  locationIdOf,
  namesOf,
  optionalText,
  priorities,
  priorityNumberOf,
  requiredText,
  taskRefOf,
  timeOf,
  workspaceIdOfLink,
} from "./input.ts";
import type { TaskRef } from "./input.ts";
import {
  commentDeletedOutput,
  commentOutput,
  commentsOutput,
  deletedOutput,
  eventOutput,
  fieldSetOutput,
  fieldsOutput,
  folderOutput,
  foldersOutput,
  listsOutput,
  membersOutput,
  oneListOutput,
  spaceOutput,
  spacesOutput,
  taskOutput,
  tasksOutput,
  workspacesOutput,
} from "./outputs.ts";
import { clickupSamples } from "./samples.ts";
import { clickupSetup } from "./setup.ts";
import {
  isoOf,
  shapeComment,
  shapeField,
  shapeFolder,
  shapeList,
  shapeMember,
  shapeSpace,
  shapeTask,
  shapeWorkspace,
} from "./shape.ts";
import {
  dedupeKeyOf,
  eventPayloadOf,
  eventPresets,
  eventsOf,
  isEcho,
  isWantedEvent,
  isWantedStatus,
  rejectionOf,
  scopes,
} from "./webhook.ts";

type Call = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

type Request = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  json?: JsonValue;
  missing?: string;
  allowMissing?: boolean;
};

type TaskFilters = {
  statuses: JsonValue;
  assignees: JsonValue;
  tags: JsonValue;
  includeClosed: (typeof choices)[number];
  subtasks: (typeof choices)[number];
  dueAfter: JsonValue;
  dueBefore: JsonValue;
  updatedAfter: JsonValue;
  orderBy: (typeof orders)[number];
};

const defaultLimit = 100;

const commentPageSize = 25;

const choices = ["no", "yes"] as const;

const createPriorities = ["none", ...priorities] as const;

const updatePriorities = ["keep", ...priorities, "none"] as const;

const descriptionFormats = ["text", "markdown"] as const;

const archiveChoices = ["keep", "yes", "no"] as const;

const listParents = ["folder", "space"] as const;

const orders = ["created", "updated", "due_date", "id"] as const;

const fieldModes = ["set", "clear"] as const;

const limitConfig = z.json().default(String(defaultLimit));

const taskField: FieldSpec = {
  kind: "text",
  name: "task",
  label: "Task",
  placeholder: "86a1b2c3d",
  help: "The ID of the task, its custom ID such as DEV-42, or its link.",
};

const listField: FieldSpec = {
  kind: "text",
  name: "list",
  label: "List",
  placeholder: "901234567",
  help: "The ID of the list or its link. In ClickUp, choose Copy link on the list. List Lists shows the IDs.",
};

const folderField: FieldSpec = {
  kind: "text",
  name: "folder",
  label: "Folder",
  placeholder: "90123456",
  help: "The ID of the folder or its link. List Folders shows the IDs.",
};

const spaceField: FieldSpec = {
  kind: "text",
  name: "space",
  label: "Space",
  placeholder: "9012345",
  help: "The ID of the space or its link. List Spaces shows the IDs.",
};

const workspaceField: FieldSpec = {
  kind: "text",
  name: "workspace",
  label: "Workspace",
  placeholder: "Acme",
  help: "Optional. The name or the ID of the Workspace. Leave empty when the token reaches only one.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const archivedField: FieldSpec = {
  kind: "select",
  name: "archived",
  label: "Archived",
  options: [
    { value: "no", label: "Leave archived ones out" },
    { value: "yes", label: "Only archived ones" },
  ],
};

const priorityOptions = [
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];

const descriptionFields: FieldSpec[] = [
  { kind: "textarea", name: "description", label: "Description", rows: 4 },
  {
    kind: "select",
    name: "descriptionFormat",
    label: "Description is",
    options: [
      { value: "text", label: "Plain text" },
      { value: "markdown", label: "Markdown" },
    ],
  },
];

const statusField: FieldSpec = {
  kind: "text",
  name: "status",
  label: "Status",
  placeholder: "in progress",
  help: "The name of a status of the task's list, as ClickUp shows it.",
};

const dateHelp =
  "A date like 2026-12-31, or a time like 2026-12-31T09:00:00Z. A time needs its zone.";

const assigneeHelp =
  "Email addresses, names or user IDs, separated by commas. me is the person the token belongs to.";

const filterFields: FieldSpec[] = [
  {
    kind: "text",
    name: "statuses",
    label: "Statuses",
    placeholder: "to do, in progress",
    help: "Optional. Only tasks in these statuses, separated by commas.",
  },
  {
    kind: "text",
    name: "assignees",
    label: "Assignees",
    placeholder: "ada@example.com",
    help: `Optional. Only tasks assigned to any of these people. ${assigneeHelp}`,
  },
  {
    kind: "text",
    name: "tags",
    label: "Tags",
    placeholder: "release",
    help: "Optional. Only tasks with any of these tags, separated by commas.",
  },
  {
    kind: "select",
    name: "includeClosed",
    label: "Closed tasks",
    options: [
      { value: "no", label: "Leave closed tasks out" },
      { value: "yes", label: "Include closed tasks" },
    ],
  },
  {
    kind: "select",
    name: "subtasks",
    label: "Subtasks",
    options: [
      { value: "no", label: "Leave subtasks out" },
      { value: "yes", label: "Include subtasks" },
    ],
  },
  {
    kind: "text",
    name: "dueAfter",
    label: "Due after",
    placeholder: "2026-12-01",
    help: `Optional. ${dateHelp}`,
  },
  {
    kind: "text",
    name: "dueBefore",
    label: "Due before",
    placeholder: "2026-12-31",
    help: `Optional. ${dateHelp}`,
  },
  {
    kind: "text",
    name: "updatedAfter",
    label: "Updated after",
    placeholder: "2026-12-01T09:00:00Z",
    help: `Optional. ${dateHelp}`,
  },
  {
    kind: "select",
    name: "orderBy",
    label: "Order by",
    options: [
      { value: "created", label: "When they were created" },
      { value: "updated", label: "When they were last changed" },
      { value: "due_date", label: "Due date" },
      { value: "id", label: "ID" },
    ],
  },
];

const filterConfig = {
  statuses: z.json().default(""),
  assignees: z.json().default(""),
  tags: z.json().default(""),
  includeClosed: z.enum(choices).default("no"),
  subtasks: z.enum(choices).default("no"),
  dueAfter: z.json().default(""),
  dueBefore: z.json().default(""),
  updatedAfter: z.json().default(""),
  orderBy: z.enum(orders).default("created"),
};

const userDocs = "{ id, name, email, initials, color, avatarUrl }";

const taskDocs = `{ id, customId, name, description, markdownDescription, url, status, priority, isClosed, isArchived, assignees, creator, tags, dueDate, startDate, createdAt, updatedAt, closedAt, doneAt, timeEstimateMinutes, timeSpentMinutes, points, parentId, listId, listName, folderId, spaceId, workspaceId, customFields, fields, subtaskIds }. status is { name, type, color }, where type is open, custom, done or closed. priority is urgent, high, normal or low, or null for none. assignees is a list of ${userDocs}. tags are tag names. Dates are ISO times, or null. customFields is a list of { id, name, type, value } for every custom field the task can have, and fields holds the same values by field name, such as fields.Stage. A dropdown gives the name of its option.`;

const listDocs =
  "{ count, hasMore, items }. hasMore is true when ClickUp has more than the most results asked for.";

const spaceDocs =
  "{ id, name, isPrivate, isArchived, color, statuses }. statuses is a list of { name, type, color }.";

const folderDocs =
  "{ id, name, isHidden, isArchived, taskCount, spaceId, spaceName, lists }. lists is a list of { id, name }.";

const oneListDocs =
  "{ id, name, description, taskCount, folderId, folderName, spaceId, spaceName, isArchived, dueDate, startDate, statuses }. statuses is a list of { name, type, color } and holds the statuses a task in the list can have. folderId is null for a list that is not in a folder.";

const commentDocs = `{ id, text, taskId, author, assignee, isResolved, replyCount, postedAt }. author and assignee are ${userDocs}, or null.`;

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireField(field: string, label: string) {
  return (config: Record<string, JsonValue>) => (isBlank(config[field]) ? `Enter ${label}.` : null);
}

function send(call: Call, path: string, request: Request = {}) {
  return callClickup({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path,
    missing: request.missing,
    allowMissing: request.allowMissing,
    request: { method: request.method, json: request.json },
  });
}

function listOutputOf(items: JsonValue[], hasMore = false) {
  return { count: items.length, hasMore, items };
}

async function workspacesOf(call: Call) {
  const body = await send(call, "/team");
  return listOf(recordOf(body).teams).filter(isRecord);
}

async function workspaceIdOf(call: Call, value: JsonValue | undefined) {
  const text = optionalText(value);
  if (text && /^\d+$/.test(text)) return text;
  const linked = text ? workspaceIdOfLink(text) : null;
  if (linked) return linked;
  const workspaces = await workspacesOf(call);
  const names = workspaces.map((workspace) => stringOf(workspace.name) ?? "");
  if (!text) {
    const only = workspaces.length === 1 ? idTextOf(workspaces[0]?.id) : null;
    if (only) return only;
    throw new Error(
      workspaces.length === 0
        ? "The token reaches no Workspace."
        : `The token reaches more than one Workspace. Fill in Workspace with one of ${names.join(", ")}.`,
    );
  }
  const wanted = text.toLowerCase();
  const named = workspaces.filter(
    (workspace) => stringOf(workspace.name)?.trim().toLowerCase() === wanted,
  );
  const id = named.length === 1 ? idTextOf(named[0]?.id) : null;
  if (id) return id;
  throw new Error(
    named.length > 1
      ? `More than one Workspace is called ${text}. Use the ID of the one you mean, which List Workspaces shows.`
      : `No Workspace is called ${text}. The token reaches ${names.join(", ") || "none"}.`,
  );
}

async function taskPathOf(
  call: Call,
  ref: TaskRef,
  suffix = "",
  query: [string, string | null][] = [],
) {
  const path = `/task/${encodeURIComponent(ref.id)}${suffix}`;
  if (!ref.isCustom) return pathOf(path, query);
  const workspaceId = ref.workspaceId ?? (await workspaceIdOf(call, null));
  return pathOf(path, [...query, ["custom_task_ids", "true"], ["team_id", workspaceId]]);
}

function memberIdOf(workspaces: JsonRecord[], text: string) {
  const wanted = text.toLowerCase();
  const ids = new Set<number>();
  for (const workspace of workspaces) {
    for (const member of listOf(workspace.members)) {
      const user = recordOf(recordOf(member).user);
      const isNamed =
        stringOf(user.email)?.toLowerCase() === wanted ||
        stringOf(user.username)?.trim().toLowerCase() === wanted;
      if (isNamed && typeof user.id === "number") ids.add(user.id);
    }
  }
  if (ids.size === 1) return [...ids][0]!;
  throw new Error(
    ids.size > 1
      ? `More than one person is called ${text}. Use an email address or the user ID, which List Members shows.`
      : `No one in the Workspace is called ${text}. Use an email address, a full name or the user ID, which List Members shows.`,
  );
}

async function userIdsOf(call: Call, value: JsonValue | undefined) {
  const ids: number[] = [];
  let workspaces: JsonRecord[] | null = null;
  for (const name of namesOf(value)) {
    if (/^\d+$/.test(name)) {
      ids.push(Number(name));
    } else if (name.toLowerCase() === "me") {
      const user = recordOf(recordOf(await send(call, "/user")).user);
      if (typeof user.id !== "number") throw new Error("ClickUp did not say who the token is.");
      ids.push(user.id);
    } else {
      workspaces ??= await workspacesOf(call);
      ids.push(memberIdOf(workspaces, name));
    }
  }
  return [...new Set(ids)];
}

function descriptionOf(value: JsonValue, format: (typeof descriptionFormats)[number]): JsonRecord {
  const text = optionalText(value);
  if (!text) return {};
  return format === "markdown" ? { markdown_content: text } : { description: text };
}

function priorityChangeOf(priority: (typeof updatePriorities)[number]): JsonRecord {
  if (priority === "keep") return {};
  return { priority: priority === "none" ? null : priorityNumberOf(priority) };
}

function fieldEntriesOf(value: JsonValue): [string, JsonValue][] {
  const parsed = jsonOf(value, "Custom fields");
  if (parsed === null || parsed === "") return [];
  if (Array.isArray(parsed)) {
    return parsed.map((item) => {
      const entry = recordOf(item);
      const key = stringOf(entry.id) ?? stringOf(entry.name);
      if (!key) throw new Error("Each custom field needs an id or a name.");
      return [key, entry.value ?? null];
    });
  }
  if (!isRecord(parsed)) {
    throw new Error('Custom fields must be JSON such as { "Stage": "Review", "Budget": 1200 }.');
  }
  return Object.entries(parsed);
}

async function customFieldsOf(call: Call, listId: string, value: JsonValue): Promise<JsonRecord> {
  const entries = fieldEntriesOf(value);
  if (entries.length === 0) return {};
  const body = await send(call, `/list/${listId}/field`, { missing: "that list" });
  const fields = listOf(recordOf(body).fields);
  return {
    custom_fields: entries.map(([key, raw]) => {
      const field = fieldNamed(fields, key, "That list");
      return { id: field.id ?? null, ...fieldValueOf(field, raw) };
    }),
  };
}

async function filterQueryOf(call: Call, config: TaskFilters): Promise<[string, string | null][]> {
  const assignees = await userIdsOf(call, config.assignees);
  return [
    ["order_by", config.orderBy],
    ["include_closed", config.includeClosed === "yes" ? "true" : null],
    ["subtasks", config.subtasks === "yes" ? "true" : null],
    ...namesOf(config.statuses).map((status): [string, string] => ["statuses[]", status]),
    ...assignees.map((id): [string, string] => ["assignees[]", String(id)]),
    ...namesOf(config.tags).map((tag): [string, string] => ["tags[]", tag]),
    ["due_date_gt", timeOf(config.dueAfter, "Due after")],
    ["due_date_lt", timeOf(config.dueBefore, "Due before")],
    ["date_updated_gt", timeOf(config.updatedAfter, "Updated after")],
  ];
}

function containsText(task: JsonValue, search: string) {
  const record = recordOf(task);
  const haystack = [record.name, record.text_content, record.custom_id]
    .map((part) => stringOf(part) ?? "")
    .join("\n")
    .toLowerCase();
  return haystack.includes(search);
}

async function tasksOf(
  call: Call,
  path: string,
  query: [string, string | null][],
  max: number,
  missing: string,
  search: string | null = null,
) {
  const wanted = search?.toLowerCase() ?? null;
  const result = await listTasks({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path,
    query,
    max,
    missing,
    keep: wanted ? (task) => containsText(task, wanted) : undefined,
  });
  return listOutputOf(result.items.map(shapeTask), result.hasMore);
}

// Comments come newest first, a page at a time. The next page starts after the date and the ID
// of the last comment of the page before.
async function commentsOf(call: Call, ref: TaskRef, max: number) {
  const items: JsonRecord[] = [];
  let last: JsonRecord | null = null;
  for (;;) {
    const path = await taskPathOf(call, ref, "/comment", [
      ["start", last ? idTextOf(last.date) : null],
      ["start_id", last ? idTextOf(last.id) : null],
    ]);
    const body = await send(call, path, { missing: "that task" });
    const seen = new Set(items.map((item) => item.id));
    const rows = listOf(recordOf(body).comments)
      .filter(isRecord)
      .filter((row) => !seen.has(row.id));
    items.push(...rows);
    last = rows.at(-1) ?? null;
    if (items.length >= max) {
      return { items: items.slice(0, max), hasMore: items.length > max };
    }
    if (rows.length < commentPageSize || !last) return { items, hasMore: false };
  }
}

async function updateTask(call: Call, ref: TaskRef, json: JsonRecord) {
  if (Object.keys(json).length === 0) throw new Error("Fill in at least one thing to change.");
  const task = await send(call, await taskPathOf(call, ref), {
    method: "PUT",
    json,
    missing: "that task",
  });
  return { output: shapeTask(task) };
}

function scopeOf(scope: (typeof scopes)[number], target: JsonValue): JsonRecord {
  if (scope === "workspace") return {};
  if (scope === "task") {
    const ref = taskRefOf(target);
    if (ref.isCustom) {
      throw new Error("Use the task's own ID or link here. A custom task ID is not accepted.");
    }
    return { task_id: ref.id };
  }
  return { [`${scope}_id`]: Number(locationIdOf(target, scope)) };
}

export const clickupPlugin = definePlugin({
  id: "clickup",
  name: "ClickUp",
  description:
    "Create, find and update tasks, comment on them, set custom fields, and start workflows when tasks change.",
  icon: "ClipboardText",
  hosts: [apiHost],
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: authorizationOf(values) }),
      label: "ClickUp account",
      description:
        "Read and change tasks, comments, lists and custom fields, and react to changes.",
      setupGuide: "/plugins/clickup/#set-up",
      setup: clickupSetup,
      fields: [{ kind: "secret", name: "token", label: "API token", placeholder: "pk_..." }],
      test: async ({ values, http, signal }) => {
        const body = await callClickup({ http, values, signal, path: "/user" });
        const user = recordOf(recordOf(body).user);
        const name = stringOf(user.email) ?? stringOf(user.username);
        return name ? `Connected to ClickUp as ${name}.` : "Connected to ClickUp.";
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "ClickUp Event",
      description:
        "Start the workflow when a task is created, updated, changes status or gets a comment.",
      keyPrefix: "clickup_event",
      install: "token",
      docs: {
        result: `{ id, event, taskId, listId, folderId, spaceId, webhookId, user, at, changes, status, comment, payload }. event is the ClickUp event, such as taskCreated, taskUpdated, taskStatusUpdated or taskCommentPosted. taskId is the ID of the task, and ClickUp does not send the task itself, so add a Get Task node to read it. user is ${userDocs} for who made the change. changes lists what changed as { id, field, before, after, at }, where field is a name such as status, assignee_add, due_date, priority, content or comment. status is { from, to, type } when the status changed, and null otherwise. comment is set for comment events and is ${commentDocs} payload is the full ClickUp payload. Runs only while the workflow is published and on. Turning the workflow on adds a webhook to the Workspace and turning it off removes it. ClickUp sends an event again when a delivery fails, and the repeat is skipped. A workflow that changes the task that started it can start itself again, so pick a narrow event. ClickUp stops a webhook that keeps failing, so turn the workflow off and on again if events stop arriving, and after replacing the API token.`,
      },
      output: eventOutput,
      sample: clickupSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("task_created"),
        customEvents: z.json().default(""),
        status: z.json().default(""),
        workspace: z.json().default(""),
        scope: z.enum(scopes).default("workspace"),
        target: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Event",
          options: [
            { value: "task_created", label: "Task created" },
            { value: "task_updated", label: "Task updated" },
            { value: "task_status_changed", label: "Task status changed" },
            { value: "task_assigned", label: "Task assignees changed" },
            { value: "task_due_changed", label: "Task due date changed" },
            { value: "task_moved", label: "Task moved to another list" },
            { value: "task_deleted", label: "Task deleted" },
            { value: "comment_posted", label: "Comment posted on a task" },
            { value: "task_any", label: "Any task event" },
            { value: "custom", label: "A list of events" },
          ],
          help: "Task updated covers every change to a task, comments and status changes included.",
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event names",
          rows: 3,
          placeholder: "taskCreated\ntaskPriorityUpdated",
          help: "One ClickUp webhook event per line, such as taskTagUpdated, taskTimeTrackedUpdated, listCreated or goalUpdated. Use * for every event.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          kind: "text",
          name: "status",
          label: "Only when the status becomes",
          placeholder: "complete",
          help: "Optional. The name of a status. Separate several with commas to run for any of them.",
          showWhen: { field: "events", equals: ["task_status_changed"] },
        },
        workspaceField,
        {
          kind: "select",
          name: "scope",
          label: "Watch",
          options: [
            { value: "workspace", label: "The whole Workspace" },
            { value: "space", label: "One space" },
            { value: "folder", label: "One folder" },
            { value: "list", label: "One list" },
            { value: "task", label: "One task" },
          ],
        },
        {
          kind: "text",
          name: "target",
          label: "Space, folder, list or task",
          placeholder: "901234567",
          help: "The ID or the link of what to watch.",
          showWhen: { field: "scope", equals: ["space", "folder", "list", "task"] },
        },
      ],
      validate: (config) => {
        if (config.events === "custom" && isBlank(config.customEvents)) {
          return "Enter at least one event.";
        }
        const scope = config.scope ?? "workspace";
        return scope !== "workspace" && isBlank(config.target) ? `Enter a ${scope}.` : null;
      },
      method: () => "POST",
      parse: async ({ request, config, state }) => {
        const secret = savedSecretOf(state);
        if (!secret) {
          return answerOf(401, {
            error: "This workflow has no ClickUp webhook. Turn it off and on again.",
          });
        }
        const rejection = await rejectionOf(request, secret);
        if (rejection) return answerOf(401, { error: rejection });
        const events = eventsOf(config.events, config.customEvents);
        const isSkipped =
          !isWantedEvent(request.body, events) ||
          isEcho(request.body, events) ||
          (config.events === "task_status_changed" && !isWantedStatus(request.body, config.status));
        if (isSkipped) return answerOf(200, { skipped: true });
        const dedupeKey = dedupeKeyOf(request.body);
        return { payload: eventPayloadOf(request.body), ...(dedupeKey ? { dedupeKey } : {}) };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const call = { http, installed, signal };
        const events = eventsOf(config.events, config.customEvents);
        const scope = scopeOf(config.scope, config.target);
        const workspaceId = await workspaceIdOf(
          call,
          isBlank(config.workspace)
            ? workspaceIdOfLink(optionalText(config.target) ?? "")
            : config.workspace,
        );
        const body = await send(call, `/team/${workspaceId}/webhook`, {
          method: "POST",
          json: { endpoint: webhookUrl, events, ...scope },
          missing: "that Workspace, or what the trigger watches",
        });
        const webhook = recordOf(recordOf(body).webhook);
        const webhookId = stringOf(recordOf(body).id) ?? stringOf(webhook.id);
        const secret = stringOf(webhook.secret);
        if (!webhookId || !secret) {
          throw new Error("ClickUp did not return the ID and the secret of the new webhook.");
        }
        return { webhookId, secret, workspaceId };
      },
      disable: async ({ installed, http, signal, state }) => {
        const webhookId = isRecord(state) ? stringOf(state.webhookId) : null;
        if (!webhookId) return;
        await send({ http, installed, signal }, `/webhook/${encodeURIComponent(webhookId)}`, {
          method: "DELETE",
          allowMissing: true,
        });
      },
    },
  },
  actions: {
    create_task: {
      label: "Create Task",
      description: "Add a task to a list, with a status, assignees, dates, tags and custom fields.",
      keyPrefix: "clickup_task",
      install: "token",
      docs: {
        result: `The new task: ${taskDocs} A task without a status starts in the first status of the list.`,
      },
      output: taskOutput,
      sample: clickupSamples.task,
      config: z.object({
        list: z.json().default(""),
        name: z.json().default(""),
        description: z.json().default(""),
        descriptionFormat: z.enum(descriptionFormats).default("text"),
        status: z.json().default(""),
        priority: z.enum(createPriorities).default("none"),
        assignees: z.json().default(""),
        tags: z.json().default(""),
        due: z.json().default(""),
        start: z.json().default(""),
        estimate: z.json().default(""),
        parent: z.json().default(""),
        customFields: z.json().default(""),
        notifyAll: z.enum(choices).default("no"),
      }),
      fields: [
        listField,
        { kind: "text", name: "name", label: "Task name", placeholder: "Write the release notes" },
        ...descriptionFields,
        { ...statusField, help: `Optional. ${statusField.help} Empty uses the list's first.` },
        {
          kind: "select",
          name: "priority",
          label: "Priority",
          options: [{ value: "none", label: "No priority" }, ...priorityOptions],
        },
        {
          kind: "text",
          name: "assignees",
          label: "Assignees",
          placeholder: "ada@example.com",
          help: `Optional. ${assigneeHelp}`,
        },
        {
          kind: "text",
          name: "tags",
          label: "Tags",
          placeholder: "release, docs",
          help: "Optional. Tag names, separated by commas.",
        },
        {
          kind: "text",
          name: "due",
          label: "Due date",
          placeholder: "2026-12-31",
          help: `Optional. ${dateHelp}`,
        },
        {
          kind: "text",
          name: "start",
          label: "Start date",
          placeholder: "2026-12-01",
          help: `Optional. ${dateHelp}`,
        },
        {
          kind: "text",
          name: "estimate",
          label: "Time estimate",
          placeholder: "90",
          help: "Optional. In minutes.",
        },
        {
          kind: "text",
          name: "parent",
          label: "Parent task",
          placeholder: "86a1b2c3d",
          help: "Optional. The ID or link of a task in the same list, to add this one as its subtask.",
        },
        {
          kind: "code",
          language: "json",
          name: "customFields",
          label: "Custom fields",
          placeholder: '{ "Stage": "Review", "Budget": 1200 }',
          help: "Optional. Field names or IDs with their values. A dropdown takes the name of an option, labels a list of names, a date a date, a checkbox true or false and people a list of user IDs.",
        },
        {
          kind: "select",
          name: "notifyAll",
          label: "Notify",
          options: [
            { value: "no", label: "Assignees and watchers" },
            { value: "yes", label: "Everyone, the creator too" },
          ],
        },
      ],
      validate: (config) => {
        if (isBlank(config.list)) return "Enter a list.";
        return isBlank(config.name) ? "Enter a task name." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const listId = locationIdOf(config.list, "list");
        const name = requiredText(config.name, "a task name");
        const status = optionalText(config.status);
        const assignees = await userIdsOf(call, config.assignees);
        const tags = namesOf(config.tags);
        const parent = isBlank(config.parent) ? null : taskRefOf(config.parent);
        if (parent?.isCustom) {
          throw new Error(
            "Use the parent task's own ID or link. A custom task ID is not accepted.",
          );
        }
        const task = await send(call, `/list/${listId}/task`, {
          method: "POST",
          missing: "that list",
          json: {
            name,
            ...descriptionOf(config.description, config.descriptionFormat),
            ...(status ? { status } : {}),
            ...(config.priority === "none" ? {} : { priority: priorityNumberOf(config.priority) }),
            ...(assignees.length > 0 ? { assignees } : {}),
            ...(tags.length > 0 ? { tags } : {}),
            ...dateChangeOf(config.due, "due_date", "Due date", false),
            ...dateChangeOf(config.start, "start_date", "Start date", false),
            ...estimateOf(config.estimate, false),
            ...(parent ? { parent: parent.id } : {}),
            ...(await customFieldsOf(call, listId, config.customFields)),
            notify_all: config.notifyAll === "yes",
          },
        });
        return { output: shapeTask(task) };
      },
    },
    get_task: {
      label: "Get Task",
      description: "Read one task with its status, assignees, dates and custom fields.",
      keyPrefix: "clickup_task",
      install: "token",
      docs: { result: taskDocs },
      output: taskOutput,
      sample: clickupSamples.task,
      config: z.object({
        task: z.json().default(""),
        subtasks: z.enum(choices).default("no"),
        markdown: z.enum(choices).default("no"),
      }),
      fields: [
        taskField,
        {
          kind: "select",
          name: "subtasks",
          label: "Subtasks",
          options: [
            { value: "no", label: "Leave them out" },
            { value: "yes", label: "List their IDs in subtaskIds" },
          ],
        },
        {
          kind: "select",
          name: "markdown",
          label: "Markdown description",
          options: [
            { value: "no", label: "Leave it out" },
            { value: "yes", label: "Read it into markdownDescription" },
          ],
        },
      ],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const path = await taskPathOf(call, taskRefOf(config.task), "", [
          ["include_subtasks", config.subtasks === "yes" ? "true" : null],
          ["include_markdown_description", config.markdown === "yes" ? "true" : null],
        ]);
        return { output: shapeTask(await send(call, path, { missing: "that task" })) };
      },
    },
    list_tasks: {
      label: "List Tasks",
      description: "Read the tasks of a list, filtered by status, assignee, tag or date.",
      keyPrefix: "clickup_tasks",
      install: "token",
      docs: {
        result: `${listDocs} Each item is ${taskDocs} Closed tasks and subtasks are left out unless asked for.`,
      },
      output: tasksOutput,
      sample: clickupSamples.tasks,
      config: z.object({ list: z.json().default(""), ...filterConfig, limit: limitConfig }),
      fields: [listField, ...filterFields, limitField],
      validate: requireField("list", "a list"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const listId = locationIdOf(config.list, "list");
        const max = limitOf(config.limit, defaultLimit);
        const query = await filterQueryOf(call, config);
        return {
          output: await tasksOf(call, `/list/${listId}/task`, query, max, "that list"),
        };
      },
    },
    search_tasks: {
      label: "Search Tasks",
      description:
        "Find tasks across a Workspace by text, space, folder, list, status, assignee, tag or date.",
      keyPrefix: "clickup_tasks",
      install: "token",
      docs: {
        result: `${listDocs} Each item is ${taskDocs} Text is matched against the name, the description and the custom ID of each task after ClickUp has applied the other filters, so narrow a large Workspace with a space, a list or a date.`,
      },
      output: tasksOutput,
      sample: clickupSamples.tasks,
      config: z.object({
        workspace: z.json().default(""),
        search: z.json().default(""),
        spaces: z.json().default(""),
        folders: z.json().default(""),
        lists: z.json().default(""),
        ...filterConfig,
        limit: limitConfig,
      }),
      fields: [
        workspaceField,
        {
          kind: "text",
          name: "search",
          label: "Text",
          placeholder: "release notes",
          help: "Optional. Only tasks whose name or description holds this text.",
        },
        {
          kind: "text",
          name: "spaces",
          label: "Spaces",
          help: "Optional. IDs or links of spaces, separated by commas.",
        },
        {
          kind: "text",
          name: "folders",
          label: "Folders",
          help: "Optional. IDs or links of folders, separated by commas.",
        },
        {
          kind: "text",
          name: "lists",
          label: "Lists",
          help: "Optional. IDs or links of lists, separated by commas.",
        },
        ...filterFields,
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const max = limitOf(config.limit, defaultLimit);
        const workspaceId = await workspaceIdOf(call, config.workspace);
        const idsOf = (value: JsonValue, kind: "space" | "folder" | "list", key: string) =>
          namesOf(value).map((item): [string, string] => [key, locationIdOf(item, kind)]);
        const query = [
          ...idsOf(config.spaces, "space", "space_ids[]"),
          ...idsOf(config.folders, "folder", "project_ids[]"),
          ...idsOf(config.lists, "list", "list_ids[]"),
          ...(await filterQueryOf(call, config)),
        ];
        return {
          output: await tasksOf(
            call,
            `/team/${workspaceId}/task`,
            query,
            max,
            "that Workspace",
            optionalText(config.search),
          ),
        };
      },
    },
    update_task: {
      label: "Update Task",
      description: "Change a task's name, description, status, priority, dates and assignees.",
      keyPrefix: "clickup_task",
      install: "token",
      docs: {
        result: `${taskDocs} Fields left empty stay as they are. Write none in Due date, Start date or Time estimate to clear it.`,
      },
      output: taskOutput,
      sample: clickupSamples.task,
      config: z.object({
        task: z.json().default(""),
        name: z.json().default(""),
        description: z.json().default(""),
        descriptionFormat: z.enum(descriptionFormats).default("text"),
        status: z.json().default(""),
        priority: z.enum(updatePriorities).default("keep"),
        due: z.json().default(""),
        start: z.json().default(""),
        estimate: z.json().default(""),
        addAssignees: z.json().default(""),
        removeAssignees: z.json().default(""),
        parent: z.json().default(""),
        archived: z.enum(archiveChoices).default("keep"),
      }),
      fields: [
        taskField,
        { kind: "text", name: "name", label: "Task name", help: "Optional." },
        ...descriptionFields,
        { ...statusField, help: `Optional. ${statusField.help}` },
        {
          kind: "select",
          name: "priority",
          label: "Priority",
          options: [
            { value: "keep", label: "Keep as it is" },
            ...priorityOptions,
            { value: "none", label: "No priority" },
          ],
        },
        {
          kind: "text",
          name: "due",
          label: "Due date",
          placeholder: "2026-12-31",
          help: `Optional. ${dateHelp} none clears it.`,
        },
        {
          kind: "text",
          name: "start",
          label: "Start date",
          placeholder: "2026-12-01",
          help: `Optional. ${dateHelp} none clears it.`,
        },
        {
          kind: "text",
          name: "estimate",
          label: "Time estimate",
          placeholder: "90",
          help: "Optional. In minutes. none clears it.",
        },
        {
          kind: "text",
          name: "addAssignees",
          label: "Add assignees",
          placeholder: "ada@example.com",
          help: `Optional. ${assigneeHelp}`,
        },
        {
          kind: "text",
          name: "removeAssignees",
          label: "Remove assignees",
          help: `Optional. ${assigneeHelp}`,
        },
        {
          kind: "text",
          name: "parent",
          label: "Parent task",
          help: "Optional. The ID or link of a task in the same list, to move this one under it.",
        },
        {
          kind: "select",
          name: "archived",
          label: "Archived",
          options: [
            { value: "keep", label: "Keep as it is" },
            { value: "yes", label: "Archive the task" },
            { value: "no", label: "Bring the task back" },
          ],
        },
      ],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const ref = taskRefOf(config.task);
        const name = optionalText(config.name);
        const status = optionalText(config.status);
        const add = await userIdsOf(call, config.addAssignees);
        const rem = await userIdsOf(call, config.removeAssignees);
        const parent = isBlank(config.parent) ? null : taskRefOf(config.parent);
        if (parent?.isCustom) {
          throw new Error(
            "Use the parent task's own ID or link. A custom task ID is not accepted.",
          );
        }
        return updateTask(call, ref, {
          ...(name ? { name } : {}),
          ...descriptionOf(config.description, config.descriptionFormat),
          ...(status ? { status } : {}),
          ...priorityChangeOf(config.priority),
          ...dateChangeOf(config.due, "due_date", "Due date", true),
          ...dateChangeOf(config.start, "start_date", "Start date", true),
          ...estimateOf(config.estimate, true),
          ...(add.length > 0 || rem.length > 0 ? { assignees: { add, rem } } : {}),
          ...(parent ? { parent: parent.id } : {}),
          ...(config.archived === "keep" ? {} : { archived: config.archived === "yes" }),
        });
      },
    },
    set_status: {
      label: "Set Task Status",
      description: "Move a task to another status, such as in progress or complete.",
      keyPrefix: "clickup_task",
      install: "token",
      docs: {
        result: `${taskDocs} The status must be one of the task's list. Get List shows them under statuses.`,
      },
      output: taskOutput,
      sample: clickupSamples.task,
      config: z.object({ task: z.json().default(""), status: z.json().default("") }),
      fields: [taskField, statusField],
      validate: (config) => {
        if (isBlank(config.task)) return "Enter a task.";
        return isBlank(config.status) ? "Enter a status." : null;
      },
      run: async ({ config, http, installed, signal }) =>
        updateTask({ http, installed, signal }, taskRefOf(config.task), {
          status: requiredText(config.status, "a status"),
        }),
    },
    assign_task: {
      label: "Assign Task",
      description: "Add people to a task's assignees, or take them off.",
      keyPrefix: "clickup_task",
      install: "token",
      docs: { result: taskDocs },
      output: taskOutput,
      sample: clickupSamples.task,
      config: z.object({
        task: z.json().default(""),
        add: z.json().default(""),
        remove: z.json().default(""),
      }),
      fields: [
        taskField,
        {
          kind: "text",
          name: "add",
          label: "Assign to",
          placeholder: "ada@example.com",
          help: assigneeHelp,
        },
        { kind: "text", name: "remove", label: "Unassign", help: `Optional. ${assigneeHelp}` },
      ],
      validate: (config) => {
        if (isBlank(config.task)) return "Enter a task.";
        return isBlank(config.add) && isBlank(config.remove)
          ? "Enter someone to assign or unassign."
          : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const ref = taskRefOf(config.task);
        const add = await userIdsOf(call, config.add);
        const rem = await userIdsOf(call, config.remove);
        if (add.length === 0 && rem.length === 0) {
          throw new Error("Enter someone to assign or unassign.");
        }
        return updateTask(call, ref, { assignees: { add, rem } });
      },
    },
    change_tags: {
      label: "Change Task Tags",
      description: "Add tags to a task, or take tags off it.",
      keyPrefix: "clickup_task",
      install: "token",
      docs: {
        result: `The task after the change: ${taskDocs} A tag must already exist in the task's space.`,
      },
      output: taskOutput,
      sample: clickupSamples.task,
      config: z.object({
        task: z.json().default(""),
        add: z.json().default(""),
        remove: z.json().default(""),
      }),
      fields: [
        taskField,
        {
          kind: "text",
          name: "add",
          label: "Add tags",
          placeholder: "release",
          help: "Tag names, separated by commas.",
        },
        {
          kind: "text",
          name: "remove",
          label: "Remove tags",
          help: "Optional. Tag names, separated by commas.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.task)) return "Enter a task.";
        return isBlank(config.add) && isBlank(config.remove)
          ? "Enter a tag to add or remove."
          : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const ref = taskRefOf(config.task);
        const add = namesOf(config.add);
        const remove = namesOf(config.remove);
        if (add.length === 0 && remove.length === 0) {
          throw new Error("Enter a tag to add or remove.");
        }
        const change = async (tag: string, method: "POST" | "DELETE") =>
          send(call, await taskPathOf(call, ref, `/tag/${encodeURIComponent(tag)}`), {
            method,
            missing: `that task, or the tag ${tag}`,
          });
        for (const tag of add) await change(tag, "POST");
        for (const tag of remove) await change(tag, "DELETE");
        const task = await send(call, await taskPathOf(call, ref), { missing: "that task" });
        return { output: shapeTask(task) };
      },
    },
    delete_task: {
      label: "Delete Task",
      description: "Delete a task. ClickUp moves it to the trash.",
      keyPrefix: "clickup_deleted",
      install: "token",
      docs: { result: "{ taskId, deleted }. deleted is always true." },
      output: deletedOutput,
      sample: clickupSamples.deleted,
      config: z.object({ task: z.json().default("") }),
      fields: [taskField],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const ref = taskRefOf(config.task);
        await send(call, await taskPathOf(call, ref), { method: "DELETE", missing: "that task" });
        return { output: { taskId: ref.id, deleted: true } };
      },
    },
    add_comment: {
      label: "Add Comment",
      description: "Post a comment on a task, and assign it to someone if you like.",
      keyPrefix: "clickup_comment",
      install: "token",
      docs: { result: `The new comment: ${commentDocs} author is null for a new comment.` },
      output: commentOutput,
      sample: clickupSamples.comment,
      config: z.object({
        task: z.json().default(""),
        text: z.json().default(""),
        assignee: z.json().default(""),
        notifyAll: z.enum(choices).default("no"),
      }),
      fields: [
        taskField,
        { kind: "textarea", name: "text", label: "Comment", rows: 4 },
        {
          kind: "text",
          name: "assignee",
          label: "Assign the comment to",
          placeholder: "ada@example.com",
          help: "Optional. An email address, a name, a user ID or me. The comment then shows as something for that person to resolve.",
        },
        {
          kind: "select",
          name: "notifyAll",
          label: "Notify",
          options: [
            { value: "no", label: "Assignees and watchers" },
            { value: "yes", label: "Everyone, the author too" },
          ],
        },
      ],
      validate: (config) => {
        if (isBlank(config.task)) return "Enter a task.";
        return isBlank(config.text) ? "Enter a comment." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const ref = taskRefOf(config.task);
        const text = requiredText(config.text, "a comment");
        const [assignee] = await userIdsOf(call, config.assignee);
        const body = await send(call, await taskPathOf(call, ref, "/comment"), {
          method: "POST",
          missing: "that task",
          json: {
            comment_text: text,
            ...(assignee === undefined ? {} : { assignee }),
            notify_all: config.notifyAll === "yes",
          },
        });
        const created = recordOf(body);
        return {
          output: {
            ...shapeComment({ id: created.id ?? null, comment_text: text }, ref.id),
            postedAt: isoOf(created.date),
          },
        };
      },
    },
    list_comments: {
      label: "List Comments",
      description: "Read the comments on a task, newest first.",
      keyPrefix: "clickup_comments",
      install: "token",
      docs: { result: `${listDocs} Each item is ${commentDocs}` },
      output: commentsOutput,
      sample: clickupSamples.comments,
      config: z.object({ task: z.json().default(""), limit: limitConfig }),
      fields: [taskField, limitField],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const ref = taskRefOf(config.task);
        const max = limitOf(config.limit, defaultLimit);
        const result = await commentsOf({ http, installed, signal }, ref, max);
        return {
          output: listOutputOf(
            result.items.map((item) => shapeComment(item, ref.isCustom ? null : ref.id)),
            result.hasMore,
          ),
        };
      },
    },
    delete_comment: {
      label: "Delete Comment",
      description: "Delete a comment from a task.",
      keyPrefix: "clickup_deleted",
      install: "token",
      docs: { result: "{ commentId, deleted }. deleted is always true." },
      output: commentDeletedOutput,
      sample: clickupSamples.commentDeleted,
      config: z.object({ comment: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "comment",
          label: "Comment",
          placeholder: "90120012345678",
          help: "The ID of the comment, which List Comments and the trigger show as id.",
        },
      ],
      validate: requireField("comment", "a comment"),
      run: async ({ config, http, installed, signal }) => {
        const commentId = commentIdOf(config.comment);
        await send({ http, installed, signal }, `/comment/${commentId}`, {
          method: "DELETE",
          missing: "that comment",
        });
        return { output: { commentId, deleted: true } };
      },
    },
    set_custom_field: {
      label: "Set Custom Field",
      description: "Fill in or clear one custom field of a task.",
      keyPrefix: "clickup_field",
      install: "token",
      docs: {
        result:
          "{ taskId, fieldId, fieldName, value, cleared }. value is what was sent to ClickUp, so a dropdown shows the ID of the option that was picked by name. The field is found by name among the custom fields of the task, which costs one extra request. A dropdown takes the name of an option, labels a list of names, a date a date such as 2026-12-31, a checkbox true or false, a number or money field a number, people a list of user IDs and a rating a whole number. ClickUp limits how often a Free Forever Workspace can set custom fields.",
      },
      output: fieldSetOutput,
      sample: clickupSamples.fieldSet,
      config: z.object({
        task: z.json().default(""),
        field: z.json().default(""),
        mode: z.enum(fieldModes).default("set"),
        value: z.json().default(""),
      }),
      fields: [
        taskField,
        {
          kind: "text",
          name: "field",
          label: "Custom field",
          placeholder: "Stage",
          help: "The name of the field, or its ID. List Custom Fields shows both.",
        },
        {
          kind: "select",
          name: "mode",
          label: "Do",
          options: [
            { value: "set", label: "Set the value" },
            { value: "clear", label: "Clear the value" },
          ],
        },
        {
          kind: "text",
          name: "value",
          label: "Value",
          placeholder: "Review",
          help: "What to put in the field. For labels and people, separate several with commas.",
          showWhen: { field: "mode", equals: ["set"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.task)) return "Enter a task.";
        if (isBlank(config.field)) return "Enter a custom field.";
        return (config.mode ?? "set") === "set" && isBlank(config.value) ? "Enter a value." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const ref = taskRefOf(config.task);
        const reference = requiredText(config.field, "a custom field");
        const task = recordOf(
          await send(call, await taskPathOf(call, ref), { missing: "that task" }),
        );
        const taskId = stringOf(task.id) ?? ref.id;
        const field = fieldNamed(listOf(task.custom_fields), reference, "That task");
        const fieldId = stringOf(field.id) ?? reference;
        const path = `/task/${encodeURIComponent(taskId)}/field/${encodeURIComponent(fieldId)}`;
        const fieldName = stringOf(field.name);
        if (config.mode === "clear") {
          await send(call, path, { method: "DELETE", missing: "that custom field" });
          return { output: { taskId, fieldId, fieldName, value: null, cleared: true } };
        }
        if (isBlank(config.value)) throw new Error("Enter a value.");
        const json = fieldValueOf(field, config.value);
        await send(call, path, { method: "POST", json, missing: "that custom field" });
        return {
          output: { taskId, fieldId, fieldName, value: json.value ?? null, cleared: false },
        };
      },
    },
    list_custom_fields: {
      label: "List Custom Fields",
      description: "Read the custom fields tasks in a list can have, with their options.",
      keyPrefix: "clickup_fields",
      install: "token",
      docs: {
        result: `${listDocs} Each item is { id, name, type, isRequired, options, createdAt }. type is the ClickUp field type, such as short_text, number, drop_down, labels, date, checkbox or users. options is a list of { id, name, color } for dropdown and labels fields.`,
      },
      output: fieldsOutput,
      sample: clickupSamples.fields,
      config: z.object({ list: z.json().default("") }),
      fields: [listField],
      validate: requireField("list", "a list"),
      run: async ({ config, http, installed, signal }) => {
        const listId = locationIdOf(config.list, "list");
        const body = await send({ http, installed, signal }, `/list/${listId}/field`, {
          missing: "that list",
        });
        return { output: listOutputOf(listOf(recordOf(body).fields).map(shapeField)) };
      },
    },
    list_workspaces: {
      label: "List Workspaces",
      description: "Read the Workspaces the token can reach.",
      keyPrefix: "clickup_workspaces",
      install: "token",
      docs: { result: `${listDocs} Each item is { id, name, color, avatarUrl, memberCount }.` },
      output: workspacesOutput,
      sample: clickupSamples.workspaces,
      config: z.object({}),
      fields: [],
      run: async ({ http, installed, signal }) => {
        const workspaces = await workspacesOf({ http, installed, signal });
        return { output: listOutputOf(workspaces.map(shapeWorkspace)) };
      },
    },
    list_members: {
      label: "List Members",
      description: "Read the people in a Workspace, with the user IDs that assign tasks.",
      keyPrefix: "clickup_members",
      install: "token",
      docs: {
        result: `${listDocs} Each item is { id, name, email, initials, color, avatarUrl, role, workspaceId }. role is 1 for an owner, 2 for an admin, 3 for a member and 4 for a guest.`,
      },
      output: membersOutput,
      sample: clickupSamples.members,
      config: z.object({ workspace: z.json().default("") }),
      fields: [workspaceField],
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const workspaceId = await workspaceIdOf(call, config.workspace);
        const workspaces = await workspacesOf(call);
        const workspace = workspaces.find((item) => idTextOf(item.id) === workspaceId);
        if (!workspace) throw new Error("The token cannot reach that Workspace.");
        return {
          output: listOutputOf(
            listOf(workspace.members).map((member) => shapeMember(member, workspaceId)),
          ),
        };
      },
    },
    list_spaces: {
      label: "List Spaces",
      description: "Read the spaces of a Workspace.",
      keyPrefix: "clickup_spaces",
      install: "token",
      docs: { result: `${listDocs} Each item is ${spaceDocs}` },
      output: spacesOutput,
      sample: clickupSamples.spaces,
      config: z.object({
        workspace: z.json().default(""),
        archived: z.enum(choices).default("no"),
      }),
      fields: [workspaceField, archivedField],
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const workspaceId = await workspaceIdOf(call, config.workspace);
        const body = await send(
          call,
          pathOf(`/team/${workspaceId}/space`, [["archived", String(config.archived === "yes")]]),
          { missing: "that Workspace" },
        );
        return { output: listOutputOf(listOf(recordOf(body).spaces).map(shapeSpace)) };
      },
    },
    get_space: {
      label: "Get Space",
      description: "Read one space with its statuses.",
      keyPrefix: "clickup_space",
      install: "token",
      docs: { result: spaceDocs },
      output: spaceOutput,
      sample: clickupSamples.space,
      config: z.object({ space: z.json().default("") }),
      fields: [spaceField],
      validate: requireField("space", "a space"),
      run: async ({ config, http, installed, signal }) => {
        const spaceId = locationIdOf(config.space, "space");
        const body = await send({ http, installed, signal }, `/space/${spaceId}`, {
          missing: "that space",
        });
        return { output: shapeSpace(body) };
      },
    },
    list_folders: {
      label: "List Folders",
      description: "Read the folders of a space, with the lists in each.",
      keyPrefix: "clickup_folders",
      install: "token",
      docs: { result: `${listDocs} Each item is ${folderDocs}` },
      output: foldersOutput,
      sample: clickupSamples.folders,
      config: z.object({ space: z.json().default(""), archived: z.enum(choices).default("no") }),
      fields: [spaceField, archivedField],
      validate: requireField("space", "a space"),
      run: async ({ config, http, installed, signal }) => {
        const spaceId = locationIdOf(config.space, "space");
        const body = await send(
          { http, installed, signal },
          pathOf(`/space/${spaceId}/folder`, [["archived", String(config.archived === "yes")]]),
          { missing: "that space" },
        );
        return { output: listOutputOf(listOf(recordOf(body).folders).map(shapeFolder)) };
      },
    },
    get_folder: {
      label: "Get Folder",
      description: "Read one folder with its lists.",
      keyPrefix: "clickup_folder",
      install: "token",
      docs: { result: folderDocs },
      output: folderOutput,
      sample: clickupSamples.folder,
      config: z.object({ folder: z.json().default("") }),
      fields: [folderField],
      validate: requireField("folder", "a folder"),
      run: async ({ config, http, installed, signal }) => {
        const folderId = locationIdOf(config.folder, "folder");
        const body = await send({ http, installed, signal }, `/folder/${folderId}`, {
          missing: "that folder",
        });
        return { output: shapeFolder(body) };
      },
    },
    list_lists: {
      label: "List Lists",
      description: "Read the lists of a folder, or the lists of a space that are in no folder.",
      keyPrefix: "clickup_lists",
      install: "token",
      docs: { result: `${listDocs} Each item is ${oneListDocs}` },
      output: listsOutput,
      sample: clickupSamples.lists,
      config: z.object({
        parent: z.enum(listParents).default("folder"),
        folder: z.json().default(""),
        space: z.json().default(""),
        archived: z.enum(choices).default("no"),
      }),
      fields: [
        {
          kind: "select",
          name: "parent",
          label: "Lists of",
          options: [
            { value: "folder", label: "A folder" },
            { value: "space", label: "A space, outside its folders" },
          ],
        },
        { ...folderField, showWhen: { field: "parent", equals: ["folder"] } },
        { ...spaceField, showWhen: { field: "parent", equals: ["space"] } },
        archivedField,
      ],
      validate: (config) => {
        const parent = config.parent === "space" ? "space" : "folder";
        return isBlank(config[parent]) ? `Enter a ${parent}.` : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const parentId = locationIdOf(config[config.parent], config.parent);
        const body = await send(
          { http, installed, signal },
          pathOf(`/${config.parent}/${parentId}/list`, [
            ["archived", String(config.archived === "yes")],
          ]),
          { missing: `that ${config.parent}` },
        );
        return { output: listOutputOf(listOf(recordOf(body).lists).map(shapeList)) };
      },
    },
    get_list: {
      label: "Get List",
      description: "Read one list with the statuses its tasks can have.",
      keyPrefix: "clickup_list",
      install: "token",
      docs: { result: oneListDocs },
      output: oneListOutput,
      sample: clickupSamples.list,
      config: z.object({ list: z.json().default("") }),
      fields: [listField],
      validate: requireField("list", "a list"),
      run: async ({ config, http, installed, signal }) => {
        const listId = locationIdOf(config.list, "list");
        const body = await send({ http, installed, signal }, `/list/${listId}`, {
          missing: "that list",
        });
        return { output: shapeList(body) };
      },
    },
  },
});
