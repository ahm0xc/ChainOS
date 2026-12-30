import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type {
  FieldSpec,
  InstallTestContext,
  InstallValues,
  PluginHttp,
  WebhookParseResult,
} from "../contract.ts";
import { tokenOf } from "./api.ts";
import {
  apiHost,
  authorizeUrl,
  callTodoist,
  isRecord,
  listAll,
  listOf,
  maxListResults,
  stringOf,
  tokenUrl,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  apiPriorityOf,
  assigneeOf,
  daysBefore,
  deadlineOf,
  dueOf,
  durationOf,
  durationUnits,
  idOf,
  isBlank,
  labelsOf,
  limitOf,
  linkedIdOf,
  looksLikeId,
  nowTime,
  optionalText,
  priorities,
  requiredText,
  timeOf,
} from "./input.ts";
import {
  commentOutput,
  commentsOutput,
  completedOutput,
  completedTasksOutput,
  deletedOutput,
  eventOutput,
  labelsOutput,
  projectOutput,
  projectsOutput,
  reopenedOutput,
  sectionOutput,
  sectionsOutput,
  taskOutput,
  tasksOutput,
} from "./outputs.ts";
import { todoistSamples } from "./samples.ts";
import { todoistAppSetup, todoistSetup } from "./setup.ts";
import { shapeComment, shapeLabel, shapeProject, shapeSection, shapeTask } from "./shape.ts";
import {
  clientSecretOf,
  eventPatternsOf,
  eventPayloadOf,
  eventPresets,
  hasLabel,
  isForAccount,
  isInProject,
  isProjectReference,
  isWantedEvent,
  projectFilterOf,
  rejectionOf,
} from "./webhook.ts";

type Call = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

type Request = {
  method?: "GET" | "POST" | "DELETE";
  json?: JsonValue;
  query?: Record<string, string>;
  missing?: string;
};

const defaultLimit = 100;

const defaultCompletedDays = 7;

const accountFallback = "Todoist account";

const createPriorities = ["default", ...priorities] as const;

const updatePriorities = ["keep", ...priorities] as const;

const labelModes = ["keep", "add", "remove", "replace", "clear"] as const;

const commentTargets = ["task", "project"] as const;

const completedModes = ["completion", "due"] as const;

const viewStyles = ["list", "board", "calendar"] as const;

const choices = ["no", "yes"] as const;

const colors = [
  "default",
  "berry_red",
  "red",
  "orange",
  "yellow",
  "olive_green",
  "lime_green",
  "green",
  "mint_green",
  "teal",
  "sky_blue",
  "light_blue",
  "blue",
  "grape",
  "violet",
  "lavender",
  "magenta",
  "salmon",
  "charcoal",
  "grey",
  "taupe",
] as const;

const limitConfig = z.json().default(String(defaultLimit));

const taskField: FieldSpec = {
  kind: "text",
  name: "task",
  label: "Task",
  placeholder: "6XR4GqQQCW6Gv9h4",
  help: "The ID of the task, or its link from Copy link to task.",
};

const projectField: FieldSpec = {
  kind: "text",
  name: "project",
  label: "Project",
  placeholder: "Shopping",
  help: "The name of the project, its ID or its link.",
};

const sectionField: FieldSpec = {
  kind: "text",
  name: "section",
  label: "Section",
  placeholder: "Groceries",
  help: "Optional. The section's ID, or its name when the project is filled in.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const dueFields: FieldSpec[] = [
  {
    kind: "text",
    name: "due",
    label: "Due",
    placeholder: "tomorrow at 9am",
    help: "Written the way you would type it in Todoist, such as today, next friday at 14:00 or every monday. A date like 2026-12-31 or a time like 2026-12-31T09:00:00Z works too.",
  },
  {
    kind: "text",
    name: "dueLanguage",
    label: "Due language",
    placeholder: "en",
    help: "Optional. The two-letter language Due is written in, when it is not English.",
  },
];

const priorityOptions = [
  { value: "1", label: "Priority 1, the most urgent" },
  { value: "2", label: "Priority 2" },
  { value: "3", label: "Priority 3" },
  { value: "4", label: "Priority 4, none" },
];

const durationFields: FieldSpec[] = [
  {
    kind: "text",
    name: "duration",
    label: "Duration",
    placeholder: "30",
    help: "Optional. How long the task takes. Todoist shows it for tasks that are due at a time.",
  },
  {
    kind: "select",
    name: "durationUnit",
    label: "Duration in",
    options: [
      { value: "minute", label: "Minutes" },
      { value: "day", label: "Days" },
    ],
  },
];

const deadlineField: FieldSpec = {
  kind: "text",
  name: "deadline",
  label: "Deadline",
  placeholder: "2026-12-31",
  help: "Optional. The date the task must be done by. Deadlines need a paid Todoist plan.",
};

const commentTargetFields: FieldSpec[] = [
  {
    kind: "select",
    name: "target",
    label: "On",
    options: [
      { value: "task", label: "A task" },
      { value: "project", label: "A project" },
    ],
  },
  { ...taskField, showWhen: { field: "target", equals: ["task"] } },
  { ...projectField, showWhen: { field: "target", equals: ["project"] } },
];

const taskDocs =
  "{ id, content, description, url, projectId, sectionId, parentId, priority, labels, due, deadline, duration, isCompleted, completedAt, createdAt, updatedAt, creatorId, assigneeId, assignerId }. priority is the number Todoist shows, where 1 is the most urgent and 4 is none. labels are label names. due is { date, hasTime, text, isRecurring, timeZone, language }, or null when the task has no due date. deadline is a date such as 2026-12-31, or null.";

const listDocs =
  "{ count, hasMore, items }. hasMore is true when Todoist has more than the most results asked for.";

const projectDocs =
  "{ id, name, description, url, color, parentId, viewStyle, isInbox, isFavorite, isShared, isArchived, createdAt, updatedAt }.";

const commentDocs =
  "{ id, content, taskId, projectId, authorId, postedAt, attachment }. attachment is { name, url, type, size }, or null.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireField(field: string, label: string) {
  return (config: Record<string, JsonValue>) => (isBlank(config[field]) ? `Enter ${label}.` : null);
}

function requireTarget(config: Record<string, JsonValue>) {
  if (config.target === "project") return isBlank(config.project) ? "Enter a project." : null;
  return isBlank(config.task) ? "Enter a task." : null;
}

function send(call: Call, path: string, request: Request = {}) {
  return callTodoist({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path,
    missing: request.missing,
    request: { method: request.method, json: request.json, query: request.query },
  });
}

function list(call: Call, path: string, max: number, request: Request = {}, itemsKey?: string) {
  return listAll({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path,
    max,
    itemsKey,
    missing: request.missing,
    request: { query: request.query },
  });
}

function listOutputOf(
  result: { items: JsonValue[]; hasMore: boolean },
  shape: (item: JsonValue) => JsonValue,
) {
  const items = result.items.map(shape);
  return { count: items.length, hasMore: result.hasMore, items };
}

function namedOf(items: JsonValue[], text: string, thing: string, listNode: string) {
  const byId = items.find((item) => isRecord(item) && item.id === text);
  if (isRecord(byId)) return byId;
  const wanted = text.toLowerCase();
  const named = items.filter(
    (item) => isRecord(item) && stringOf(item.name)?.trim().toLowerCase() === wanted,
  );
  if (named.length === 0) {
    throw new Error(`No ${thing} is called ${text}. Use the ${thing}'s name, ID or link.`);
  }
  if (named.length > 1) {
    throw new Error(
      `More than one ${thing} is called ${text}. Use the ID of the one you mean, which ${listNode} shows.`,
    );
  }
  return named[0] as JsonRecord;
}

async function projectIdOf(call: Call, value: JsonValue) {
  const text = optionalText(value);
  if (!text) return null;
  if (linkedIdOf(text)) return idOf(text, "project");
  const isId = looksLikeId(text);
  if (isId && !/^\d+$/.test(text)) return text;
  const { items } = await list(call, "/projects", maxListResults);
  const isListed = items.some(
    (item) => isRecord(item) && (item.id === text || stringOf(item.name)?.trim() === text),
  );
  if (isId && !isListed) return text;
  return stringOf(namedOf(items, text, "project", "List Projects").id);
}

async function sectionIdOf(call: Call, value: JsonValue, projectId: string | null) {
  const text = optionalText(value);
  if (!text) return null;
  if (linkedIdOf(text)) return idOf(text, "section");
  if (looksLikeId(text)) return text;
  if (!projectId) {
    throw new Error(`Fill in the project to find the section ${text} by name, or use its ID.`);
  }
  const { items } = await list(call, "/sections", maxListResults, {
    query: { project_id: projectId },
    missing: "that project",
  });
  return stringOf(namedOf(items, text, "section", "List Sections").id);
}

async function requiredProjectIdOf(call: Call, value: JsonValue) {
  requiredText(value, "a project");
  const id = await projectIdOf(call, value);
  if (!id) throw new Error("Todoist did not return the ID of that project.");
  return id;
}

function taskIdOf(value: JsonValue) {
  return isBlank(value) ? null : idOf(value, "task");
}

function withoutEmpty(query: Record<string, string | null>) {
  const filled: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value) filled[key] = value;
  }
  return filled;
}

async function commentTargetOf(
  call: Call,
  config: { target: (typeof commentTargets)[number]; task: JsonValue; project: JsonValue },
) {
  if (config.target === "project") {
    return { taskId: null, projectId: await requiredProjectIdOf(call, config.project) };
  }
  return { taskId: idOf(config.task, "task"), projectId: null };
}

async function labelChangeOf(
  call: Call,
  taskId: string,
  mode: (typeof labelModes)[number],
  value: JsonValue,
): Promise<JsonRecord> {
  if (mode === "keep") return {};
  if (mode === "clear") return { labels: [] };
  const labels = labelsOf(value);
  if (labels.length === 0) throw new Error("Enter at least one label.");
  if (mode === "replace") return { labels };
  const task = await send(call, `/tasks/${taskId}`, { missing: "that task" });
  const current = listOf(isRecord(task) ? task.labels : null).filter(
    (label): label is string => typeof label === "string",
  );
  if (mode === "add") return { labels: [...new Set([...current, ...labels])] };
  const dropped = labels.map((label) => label.toLowerCase());
  return { labels: current.filter((label) => !dropped.includes(label.toLowerCase())) };
}

// The code exchange only hands back the refresh token, so reading who connected spends it once.
// Todoist issues a new one each time, and nothing else uses the one that is stored.
async function accountOf({ values, http, signal }: InstallTestContext) {
  try {
    const response = await http.request({
      method: "POST",
      url: tokenUrl,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: values.clientId ?? "",
        client_secret: values.clientSecret ?? "",
        refresh_token: values.refreshToken ?? "",
      }).toString(),
      failOnErrorStatus: false,
    });
    const token = isRecord(response.body) ? stringOf(response.body.access_token) : null;
    if (response.status >= 400 || !token) return accountFallback;
    const user = await callTodoist({ http, values: { token }, signal, path: "/user" });
    if (!isRecord(user)) return accountFallback;
    const name = stringOf(user.email) ?? stringOf(user.full_name) ?? accountFallback;
    const id = stringOf(user.id);
    return id ? `${name} (user ${id})` : name;
  } catch {
    return accountFallback;
  }
}

export const todoistPlugin = definePlugin({
  id: "todoist",
  name: "Todoist",
  description:
    "Add, find, update and complete tasks, comment on them, and start workflows when tasks change.",
  icon: "ClipboardText",
  hosts: [apiHost],
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${tokenOf(values)}` } }),
      label: "Todoist account",
      description: "Read and change the tasks, projects and comments of one Todoist account.",
      setupGuide: "/plugins/todoist/#set-up-an-account",
      setup: todoistSetup,
      fields: [{ kind: "secret", name: "token", label: "API token" }],
      test: async ({ values, http, signal }) => {
        const user = await callTodoist({ http, values, signal, path: "/user" });
        const name = isRecord(user) ? (stringOf(user.email) ?? stringOf(user.full_name)) : null;
        return name ? `Connected to Todoist as ${name}.` : "Connected to Todoist.";
      },
    },
    app: {
      label: "Todoist app",
      description: "Lets the Todoist Event trigger receive events from one Todoist app.",
      setupGuide: "/plugins/todoist/#set-up-an-app-for-the-trigger",
      setup: todoistAppSetup,
      fields: [
        { kind: "text", name: "clientId", label: "Client ID" },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        provider: "Todoist",
        apiName: "Todoist API",
        missingRefreshTokenHelp:
          "Todoist did not return a refresh token. Apps made before Todoist had refresh tokens need them turned on in the App Management Console. Turn them on for the app, or create a new app, then connect again.",
        authorizeUrl,
        tokenUrl,
        defaultScopes: ["data:read"],
        requiredScopes: ["data:read"],
        account: accountOf,
      },
      test: async ({ values }) =>
        values.account && values.account !== accountFallback
          ? `Connected as ${values.account}. Events are checked against the client secret when they arrive.`
          : "Connected. Events are checked against the client secret when they arrive.",
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Todoist Event",
      description:
        "Start the workflow when a task is added, completed or changed, or when someone comments.",
      keyPrefix: "todoist_event",
      install: "app",
      docs: {
        result: `{ event, kind, id, triggeredAt, userId, initiator, task, comment, project, section, previous, changed, updateIntent, payload }. event is the Todoist event, such as item:added, item:completed, item:updated or note:added. kind is task, comment, project, section, label, filter or reminder. task is set for task events and for comments on a task, and is ${taskDocs} comment, project and section are set for their own events and are null otherwise. For item:updated, previous is the task as it was before, when Todoist sends it, and changed lists the fields that differ, such as content, due or labels. initiator is the { id, name, email } of the person who caused the event. payload is the full Todoist payload, which is where label, filter and reminder events keep their data under event_data. Todoist sends an event again when a delivery fails, so use id to skip repeats.`,
      },
      output: eventOutput,
      sample: todoistSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
        project: z.json().default(""),
        label: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "all", label: "Every event the app sends" },
            { value: "task_added", label: "Task added" },
            { value: "task_completed", label: "Task completed" },
            { value: "task_updated", label: "Task updated" },
            { value: "tasks", label: "Any task event" },
            { value: "comment_added", label: "Comment added" },
            { value: "projects", label: "Project events" },
            { value: "sections", label: "Section events" },
            { value: "reminders", label: "Reminder fired" },
            { value: "custom", label: "A list of events" },
          ],
          help: "Todoist only sends the events ticked on the app's webhook, so tick them there too.",
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event names",
          rows: 3,
          placeholder: "item:added\nitem:completed\nnote:*",
          help: "One Todoist event per line. End with :* for every event of a kind.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          kind: "text",
          name: "project",
          label: "Only this project",
          placeholder: "6XGgm6PHrGgMpCFX",
          help: "Optional. Run only for tasks, comments and sections in this project. Takes the project's ID or link, not its name. List Projects shows the IDs.",
        },
        {
          kind: "text",
          name: "label",
          label: "Only with this label",
          placeholder: "automation",
          help: "Optional. Run only for tasks that have this label. Separate several with commas to run for any of them.",
        },
      ],
      validate: (config) => {
        if (config.events === "custom" && isBlank(config.customEvents)) {
          return "Enter at least one event.";
        }
        const project = optionalText(config.project);
        return project && !isProjectReference(project)
          ? "Only this project takes the project's ID or link, not its name. List Projects shows the IDs."
          : null;
      },
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const secret = clientSecretOf(installed);
        if (!secret) {
          return answerOf(401, { error: "Pick a connected Todoist app plugin in the trigger." });
        }
        const rejection = await rejectionOf(request, secret);
        if (rejection) return answerOf(401, { error: rejection });
        if (!isForAccount(request.body, installed?.account)) {
          return answerOf(200, { skipped: true });
        }
        const name = isRecord(request.body) ? stringOf(request.body.event_name) : null;
        const wanted =
          isWantedEvent(name, eventPatternsOf(config.events, config.customEvents)) &&
          isInProject(request.body, projectFilterOf(config.project)) &&
          hasLabel(request.body, config.label);
        if (!wanted) return answerOf(200, { skipped: true });
        return {
          payload: eventPayloadOf(request.body, request.headers["x-todoist-delivery-id"] ?? null),
        };
      },
    },
  },
  actions: {
    create_task: {
      label: "Create Task",
      description: "Add a task with a due date, priority, labels and more.",
      keyPrefix: "todoist_task",
      install: "token",
      docs: { result: taskDocs },
      output: taskOutput,
      sample: todoistSamples.task,
      config: z.object({
        content: z.json().default(""),
        description: z.json().default(""),
        project: z.json().default(""),
        section: z.json().default(""),
        parent: z.json().default(""),
        due: z.json().default(""),
        dueLanguage: z.json().default(""),
        priority: z.enum(createPriorities).default("default"),
        labels: z.json().default(""),
        deadline: z.json().default(""),
        duration: z.json().default(""),
        durationUnit: z.enum(durationUnits).default("minute"),
        assignee: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "content",
          label: "Task name",
          placeholder: "Buy milk",
          help: "Markdown works, such as **bold** and [links](https://example.com).",
        },
        { kind: "textarea", name: "description", label: "Description", rows: 3 },
        {
          ...projectField,
          help: "Optional. The name of the project, its ID or its link. Empty adds the task to the Inbox.",
        },
        sectionField,
        {
          kind: "text",
          name: "parent",
          label: "Parent task",
          placeholder: "6XR4GqQQCW6Gv9h4",
          help: "Optional. The ID or link of a task, to add this one as its sub-task.",
        },
        ...dueFields,
        {
          kind: "select",
          name: "priority",
          label: "Priority",
          options: [{ value: "default", label: "No priority" }, ...priorityOptions.slice(0, 3)],
        },
        {
          kind: "text",
          name: "labels",
          label: "Labels",
          placeholder: "errand, home",
          help: "Optional. Label names, separated by commas. A label that does not exist yet is added to the task anyway.",
        },
        deadlineField,
        ...durationFields,
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "2671355",
          help: "Optional. The user ID of a person in a shared project. The trigger shows user IDs under initiator.id.",
        },
      ],
      validate: requireField("content", "a task name"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const projectId = await projectIdOf(call, config.project);
        const sectionId = await sectionIdOf(call, config.section, projectId);
        const parentId = taskIdOf(config.parent);
        const description = optionalText(config.description);
        const labels = labelsOf(config.labels);
        const task = await send(call, "/tasks", {
          method: "POST",
          json: {
            content: requiredText(config.content, "a task name"),
            ...(description ? { description } : {}),
            ...(projectId ? { project_id: projectId } : {}),
            ...(sectionId ? { section_id: sectionId } : {}),
            ...(parentId ? { parent_id: parentId } : {}),
            ...(config.priority === "default" ? {} : { priority: apiPriorityOf(config.priority) }),
            ...(labels.length > 0 ? { labels } : {}),
            ...dueOf(config.due, config.dueLanguage),
            ...deadlineOf(config.deadline, false),
            ...durationOf(config.duration, config.durationUnit),
            ...assigneeOf(config.assignee, false),
          },
        });
        return { output: shapeTask(task) };
      },
    },
    quick_add_task: {
      label: "Quick Add Task",
      description: "Add a task from one line of text, the way Todoist's Quick Add reads it.",
      keyPrefix: "todoist_task",
      install: "token",
      docs: {
        result: `${taskDocs} Todoist reads the date, #project, /section, @label, p1 to p4 and +assignee out of the text, and leaves anything it does not understand in the task name.`,
      },
      output: taskOutput,
      sample: todoistSamples.task,
      config: z.object({
        text: z.json().default(""),
        note: z.json().default(""),
        reminder: z.json().default(""),
        autoReminder: z.enum(choices).default("no"),
      }),
      fields: [
        {
          kind: "text",
          name: "text",
          label: "Text",
          placeholder: "Call the bank tomorrow at 10 #Personal @phone p1",
          help: "Use #Project, /Section, @label, p1 to p4, +Assignee and a date in plain words. Good for text written by a person or an AI node.",
        },
        {
          kind: "textarea",
          name: "note",
          label: "Comment",
          rows: 2,
          help: "Optional. Added to the task as its first comment.",
        },
        {
          kind: "text",
          name: "reminder",
          label: "Reminder",
          placeholder: "tomorrow at 9:30",
          help: "Optional. When to remind you, in plain words. Reminders need a paid Todoist plan.",
        },
        {
          kind: "select",
          name: "autoReminder",
          label: "Default reminder",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes, when the task has a time" },
          ],
        },
      ],
      validate: requireField("text", "the text"),
      run: async ({ config, http, installed, signal }) => {
        const note = optionalText(config.note);
        const reminder = optionalText(config.reminder);
        const task = await send({ http, installed, signal }, "/tasks/quick", {
          method: "POST",
          json: {
            text: requiredText(config.text, "the text"),
            ...(note ? { note } : {}),
            ...(reminder ? { reminder } : {}),
            ...(config.autoReminder === "yes" ? { auto_reminder: true } : {}),
          },
        });
        return { output: shapeTask(task) };
      },
    },
    get_task: {
      label: "Get Task",
      description: "Read one task that is not completed yet.",
      keyPrefix: "todoist_task",
      install: "token",
      docs: { result: taskDocs },
      output: taskOutput,
      sample: todoistSamples.task,
      config: z.object({ task: z.json().default("") }),
      fields: [taskField],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const task = await send(
          { http, installed, signal },
          `/tasks/${idOf(config.task, "task")}`,
          {
            missing: "that task among the active tasks",
          },
        );
        return { output: shapeTask(task) };
      },
    },
    list_tasks: {
      label: "List Tasks",
      description: "Find active tasks with a Todoist filter, or by project, section or label.",
      keyPrefix: "todoist_tasks",
      install: "token",
      docs: {
        result: `${listDocs} Each item is ${taskDocs} Only tasks that are not completed are listed.`,
      },
      output: tasksOutput,
      sample: todoistSamples.tasks,
      config: z.object({
        filter: z.json().default(""),
        project: z.json().default(""),
        section: z.json().default(""),
        parent: z.json().default(""),
        label: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "filter",
          label: "Filter",
          placeholder: "today | overdue",
          help: "Optional. A Todoist filter, such as today, overdue, p1 & 7 days, no date, assigned to: me or search: invoice. With a filter, leave Label, Project, Section and Subtasks of empty. Empty lists every active task.",
        },
        { ...projectField, help: "Optional. The name of the project, its ID or its link." },
        sectionField,
        {
          kind: "text",
          name: "parent",
          label: "Sub-tasks of",
          placeholder: "6XR4GqQQCW6Gv9h4",
          help: "Optional. The ID or link of a task, to list only its sub-tasks.",
        },
        {
          kind: "text",
          name: "label",
          label: "Label",
          placeholder: "errand",
          help: "Optional. Only tasks with this label. With a filter, write @label inside the filter instead.",
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const max = limitOf(config.limit, defaultLimit);
        const filter = optionalText(config.filter);
        const label = labelsOf(config.label)[0] ?? null;
        if (filter && label) {
          throw new Error(
            `Leave Label empty when there is a filter, and add @${label} to the filter.`,
          );
        }
        if (filter && [config.project, config.section, config.parent].some((v) => !isBlank(v))) {
          throw new Error(
            "Todoist does not apply a project, section or parent task together with a filter. Leave them empty, and add #Project or /Section to the filter.",
          );
        }
        const projectId = await projectIdOf(call, config.project);
        const sectionId = await sectionIdOf(call, config.section, projectId);
        const query = withoutEmpty({
          query: filter,
          project_id: projectId,
          section_id: sectionId,
          parent_id: taskIdOf(config.parent),
          label,
        });
        const result = await list(call, filter ? "/tasks/filter" : "/tasks", max, { query });
        return { output: listOutputOf(result, shapeTask) };
      },
    },
    update_task: {
      label: "Update Task",
      description: "Change a task's name, due date, priority, labels and more.",
      keyPrefix: "todoist_task",
      install: "token",
      docs: {
        result: `${taskDocs} Fields left empty stay as they are.`,
      },
      output: taskOutput,
      sample: todoistSamples.task,
      config: z.object({
        task: z.json().default(""),
        content: z.json().default(""),
        description: z.json().default(""),
        due: z.json().default(""),
        dueLanguage: z.json().default(""),
        priority: z.enum(updatePriorities).default("keep"),
        labelMode: z.enum(labelModes).default("keep"),
        labels: z.json().default(""),
        deadline: z.json().default(""),
        duration: z.json().default(""),
        durationUnit: z.enum(durationUnits).default("minute"),
        assignee: z.json().default(""),
      }),
      fields: [
        taskField,
        { kind: "text", name: "content", label: "Task name", help: "Empty keeps the name." },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 3,
          help: "Empty keeps the description.",
        },
        {
          ...dueFields[0]!,
          help: "Empty keeps the due date. Enter no date to remove it. Otherwise written the way you would type it in Todoist, or a date like 2026-12-31.",
        },
        dueFields[1]!,
        {
          kind: "select",
          name: "priority",
          label: "Priority",
          options: [{ value: "keep", label: "Keep as it is" }, ...priorityOptions],
        },
        {
          kind: "select",
          name: "labelMode",
          label: "Labels",
          options: [
            { value: "keep", label: "Keep as they are" },
            { value: "add", label: "Add labels" },
            { value: "remove", label: "Remove labels" },
            { value: "replace", label: "Replace all labels" },
            { value: "clear", label: "Remove all labels" },
          ],
        },
        {
          kind: "text",
          name: "labels",
          label: "Label names",
          placeholder: "errand, home",
          help: "Label names, separated by commas.",
          showWhen: { field: "labelMode", equals: ["add", "remove", "replace"] },
        },
        { ...deadlineField, help: "Empty keeps the deadline. Enter none to remove it." },
        ...durationFields,
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "2671355",
          help: "Empty keeps the assignee. Enter a user ID, or none to unassign the task.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.task)) return "Enter a task.";
        const needsLabels = ["add", "remove", "replace"].includes(String(config.labelMode));
        return needsLabels && isBlank(config.labels) ? "Enter at least one label." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const taskId = idOf(config.task, "task");
        const content = optionalText(config.content);
        const description = optionalText(config.description);
        const changes: JsonRecord = {
          ...(content ? { content } : {}),
          ...(description ? { description } : {}),
          ...(config.priority === "keep" ? {} : { priority: apiPriorityOf(config.priority) }),
          ...dueOf(config.due, config.dueLanguage),
          ...deadlineOf(config.deadline, true),
          ...durationOf(config.duration, config.durationUnit),
          ...assigneeOf(config.assignee, true),
          ...(await labelChangeOf(call, taskId, config.labelMode, config.labels)),
        };
        if (Object.keys(changes).length === 0) {
          throw new Error("Nothing to change. Fill in at least one field besides the task.");
        }
        const task = await send(call, `/tasks/${taskId}`, {
          method: "POST",
          json: changes,
          missing: "that task",
        });
        return { output: shapeTask(task) };
      },
    },
    complete_task: {
      label: "Complete Task",
      description: "Tick a task off. A repeating task moves to its next date.",
      keyPrefix: "todoist_completed",
      install: "token",
      docs: {
        result:
          "{ taskId, completed }. Sub-tasks are completed with the task. A repeating task is not finished: it moves to its next date.",
      },
      output: completedOutput,
      sample: todoistSamples.completed,
      config: z.object({ task: z.json().default("") }),
      fields: [taskField],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const taskId = idOf(config.task, "task");
        await send({ http, installed, signal }, `/tasks/${taskId}/close`, {
          method: "POST",
          missing: "that task",
        });
        return { output: { taskId, completed: true } };
      },
    },
    reopen_task: {
      label: "Reopen Task",
      description: "Bring a completed task back.",
      keyPrefix: "todoist_reopened",
      install: "token",
      docs: {
        result: "{ taskId, reopened }. A completed parent task is reopened with its sub-task.",
      },
      output: reopenedOutput,
      sample: todoistSamples.reopened,
      config: z.object({ task: z.json().default("") }),
      fields: [taskField],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const taskId = idOf(config.task, "task");
        await send({ http, installed, signal }, `/tasks/${taskId}/reopen`, {
          method: "POST",
          missing: "that task",
        });
        return { output: { taskId, reopened: true } };
      },
    },
    move_task: {
      label: "Move Task",
      description: "Move a task to another project or section, or under another task.",
      keyPrefix: "todoist_task",
      install: "token",
      docs: {
        result: `${taskDocs} Fill in where the task goes: a parent task wins over a section, and a section over a project.`,
      },
      output: taskOutput,
      sample: todoistSamples.task,
      config: z.object({
        task: z.json().default(""),
        project: z.json().default(""),
        section: z.json().default(""),
        parent: z.json().default(""),
      }),
      fields: [
        taskField,
        {
          ...projectField,
          label: "To project",
          help: "The name of the project, its ID or its link.",
        },
        {
          ...sectionField,
          label: "To section",
          help: "Optional. The section's ID, or its name when the project is filled in.",
        },
        {
          kind: "text",
          name: "parent",
          label: "Under task",
          placeholder: "6XR4GqQQCW6Gv9h4",
          help: "Optional. The ID or link of a task, to make this one its sub-task.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.task)) return "Enter a task.";
        const hasDestination = ["project", "section", "parent"].some(
          (field) => !isBlank(config[field]),
        );
        return hasDestination ? null : "Enter where the task goes.";
      },
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const taskId = idOf(config.task, "task");
        const parentId = taskIdOf(config.parent);
        const projectId = parentId ? null : await projectIdOf(call, config.project);
        const sectionId = parentId ? null : await sectionIdOf(call, config.section, projectId);
        const destination: JsonRecord | null = parentId
          ? { parent_id: parentId }
          : sectionId
            ? { section_id: sectionId }
            : projectId
              ? { project_id: projectId }
              : null;
        if (!destination) throw new Error("Enter where the task goes.");
        const task = await send(call, `/tasks/${taskId}/move`, {
          method: "POST",
          json: destination,
          missing: "that task or the place to move it to",
        });
        return { output: shapeTask(task) };
      },
    },
    delete_task: {
      label: "Delete Task",
      description: "Delete a task and its sub-tasks for good.",
      keyPrefix: "todoist_deleted",
      install: "token",
      docs: { result: "{ taskId, deleted }. The task's sub-tasks are deleted with it." },
      output: deletedOutput,
      sample: todoistSamples.deleted,
      config: z.object({ task: z.json().default("") }),
      fields: [taskField],
      validate: requireField("task", "a task"),
      run: async ({ config, http, installed, signal }) => {
        const taskId = idOf(config.task, "task");
        await send({ http, installed, signal }, `/tasks/${taskId}`, {
          method: "DELETE",
          missing: "that task",
        });
        return { output: { taskId, deleted: true } };
      },
    },
    list_completed_tasks: {
      label: "List Completed Tasks",
      description: "Read the tasks completed in a period, for reports and reviews.",
      keyPrefix: "todoist_completed_tasks",
      install: "token",
      docs: {
        result: `${listDocs} Each item is ${taskDocs} A repeating task is listed only once it is finished for good.`,
      },
      output: completedTasksOutput,
      sample: todoistSamples.completedTasks,
      config: z.object({
        by: z.enum(completedModes).default("completion"),
        since: z.json().default(""),
        until: z.json().default(""),
        project: z.json().default(""),
        filter: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "select",
          name: "by",
          label: "Period is by",
          options: [
            { value: "completion", label: "When the task was completed" },
            { value: "due", label: "When the task was due" },
          ],
        },
        {
          kind: "text",
          name: "since",
          label: "From",
          placeholder: "2026-12-01",
          help: `Optional. A date or time. Default ${defaultCompletedDays} days ago. The period can span three months by completion and six weeks by due date.`,
        },
        {
          kind: "text",
          name: "until",
          label: "Until",
          placeholder: "2026-12-08",
          help: "Optional. A date or time. Default now.",
        },
        { ...projectField, help: "Optional. The name of the project, its ID or its link." },
        {
          kind: "text",
          name: "filter",
          label: "Filter",
          placeholder: "@work",
          help: "Optional. A Todoist filter to narrow the tasks, such as @work or p1.",
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const max = limitOf(config.limit, defaultLimit);
        const now = Date.now();
        const query = withoutEmpty({
          since: timeOf(config.since, "From") ?? daysBefore(now, defaultCompletedDays),
          until: timeOf(config.until, "Until") ?? nowTime(now),
          project_id: await projectIdOf(call, config.project),
          filter_query: optionalText(config.filter),
        });
        const path =
          config.by === "due"
            ? "/tasks/completed/by_due_date"
            : "/tasks/completed/by_completion_date";
        const result = await list(call, path, max, { query }, "items");
        return { output: listOutputOf(result, shapeTask) };
      },
    },
    add_comment: {
      label: "Add Comment",
      description: "Write a comment on a task or a project.",
      keyPrefix: "todoist_comment",
      install: "token",
      docs: { result: commentDocs },
      output: commentOutput,
      sample: todoistSamples.comment,
      config: z.object({
        target: z.enum(commentTargets).default("task"),
        task: z.json().default(""),
        project: z.json().default(""),
        content: z.json().default(""),
      }),
      fields: [
        ...commentTargetFields,
        {
          kind: "textarea",
          name: "content",
          label: "Comment",
          rows: 4,
          help: "Markdown works, such as **bold** and [links](https://example.com).",
        },
      ],
      validate: (config) =>
        requireTarget(config) ?? (isBlank(config.content) ? "Enter the comment." : null),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const target = await commentTargetOf(call, config);
        const comment = await send(call, "/comments", {
          method: "POST",
          json: {
            content: requiredText(config.content, "the comment"),
            ...(target.taskId ? { task_id: target.taskId } : { project_id: target.projectId }),
          },
          missing: target.taskId ? "that task" : "that project",
        });
        return { output: shapeComment(comment, target) };
      },
    },
    list_comments: {
      label: "List Comments",
      description: "Read the comments of a task or a project.",
      keyPrefix: "todoist_comments",
      install: "token",
      docs: { result: `${listDocs} Each item is ${commentDocs}` },
      output: commentsOutput,
      sample: todoistSamples.comments,
      config: z.object({
        target: z.enum(commentTargets).default("task"),
        task: z.json().default(""),
        project: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [...commentTargetFields, limitField],
      validate: requireTarget,
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const target = await commentTargetOf(call, config);
        const result = await list(call, "/comments", limitOf(config.limit, defaultLimit), {
          query: withoutEmpty({ task_id: target.taskId, project_id: target.projectId }),
          missing: target.taskId ? "that task" : "that project",
        });
        return { output: listOutputOf(result, (comment) => shapeComment(comment, target)) };
      },
    },
    list_projects: {
      label: "List Projects",
      description: "List the projects of the account, with their IDs.",
      keyPrefix: "todoist_projects",
      install: "token",
      docs: { result: `${listDocs} Each item is ${projectDocs}` },
      output: projectsOutput,
      sample: todoistSamples.projects,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => {
        const result = await list(
          { http, installed, signal },
          "/projects",
          limitOf(config.limit, defaultLimit),
        );
        return { output: listOutputOf(result, shapeProject) };
      },
    },
    get_project: {
      label: "Get Project",
      description: "Read one project by its name, ID or link.",
      keyPrefix: "todoist_project",
      install: "token",
      docs: { result: projectDocs },
      output: projectOutput,
      sample: todoistSamples.project,
      config: z.object({ project: z.json().default("") }),
      fields: [projectField],
      validate: requireField("project", "a project"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const projectId = await requiredProjectIdOf(call, config.project);
        const project = await send(call, `/projects/${projectId}`, { missing: "that project" });
        return { output: shapeProject(project) };
      },
    },
    create_project: {
      label: "Create Project",
      description: "Create a project, on its own or under another project.",
      keyPrefix: "todoist_project",
      install: "token",
      docs: { result: projectDocs },
      output: projectOutput,
      sample: todoistSamples.project,
      config: z.object({
        name: z.json().default(""),
        parent: z.json().default(""),
        color: z.enum(colors).default("default"),
        viewStyle: z.enum(viewStyles).default("list"),
        favorite: z.enum(choices).default("no"),
      }),
      fields: [
        { kind: "text", name: "name", label: "Name", placeholder: "Website launch" },
        {
          kind: "text",
          name: "parent",
          label: "Under project",
          placeholder: "Work",
          help: "Optional. The name, ID or link of the project to put this one under.",
        },
        {
          kind: "select",
          name: "color",
          label: "Colour",
          options: colors.map((color) => ({
            value: color,
            label:
              color === "default"
                ? "Todoist's default"
                : `${color[0]!.toUpperCase()}${color.slice(1).replace(/_/g, " ")}`,
          })),
        },
        {
          kind: "select",
          name: "viewStyle",
          label: "Layout",
          options: [
            { value: "list", label: "List" },
            { value: "board", label: "Board" },
            { value: "calendar", label: "Calendar" },
          ],
        },
        {
          kind: "select",
          name: "favorite",
          label: "Favourite",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
        },
      ],
      validate: requireField("name", "a name"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const parentId = await projectIdOf(call, config.parent);
        const project = await send(call, "/projects", {
          method: "POST",
          json: {
            name: requiredText(config.name, "a name"),
            view_style: config.viewStyle,
            ...(parentId ? { parent_id: parentId } : {}),
            ...(config.color === "default" ? {} : { color: config.color }),
            ...(config.favorite === "yes" ? { is_favorite: true } : {}),
          },
        });
        return { output: shapeProject(project) };
      },
    },
    list_sections: {
      label: "List Sections",
      description: "List the sections of a project, or of every project.",
      keyPrefix: "todoist_sections",
      install: "token",
      docs: {
        result: `${listDocs} Each item is { id, name, projectId, isArchived, createdAt, updatedAt }.`,
      },
      output: sectionsOutput,
      sample: todoistSamples.sections,
      config: z.object({ project: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          ...projectField,
          help: "Optional. The name of the project, its ID or its link. Empty lists the sections of every project.",
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const projectId = await projectIdOf(call, config.project);
        const result = await list(call, "/sections", limitOf(config.limit, defaultLimit), {
          query: withoutEmpty({ project_id: projectId }),
          missing: "that project",
        });
        return { output: listOutputOf(result, shapeSection) };
      },
    },
    create_section: {
      label: "Create Section",
      description: "Add a section to a project.",
      keyPrefix: "todoist_section",
      install: "token",
      docs: { result: "{ id, name, projectId, isArchived, createdAt, updatedAt }." },
      output: sectionOutput,
      sample: todoistSamples.section,
      config: z.object({ project: z.json().default(""), name: z.json().default("") }),
      fields: [
        projectField,
        { kind: "text", name: "name", label: "Name", placeholder: "In progress" },
      ],
      validate: (config) =>
        requireField("project", "a project")(config) ?? requireField("name", "a name")(config),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const section = await send(call, "/sections", {
          method: "POST",
          json: {
            name: requiredText(config.name, "a name"),
            project_id: await requiredProjectIdOf(call, config.project),
          },
          missing: "that project",
        });
        return { output: shapeSection(section) };
      },
    },
    list_labels: {
      label: "List Labels",
      description: "List the labels of the account.",
      keyPrefix: "todoist_labels",
      install: "token",
      docs: {
        result: `${listDocs} Each item is { id, name, color, isFavorite }. Tasks carry labels by name, so name is what the other nodes take.`,
      },
      output: labelsOutput,
      sample: todoistSamples.labels,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => {
        const result = await list(
          { http, installed, signal },
          "/labels",
          limitOf(config.limit, defaultLimit),
        );
        return { output: listOutputOf(result, shapeLabel) };
      },
    },
  },
});
