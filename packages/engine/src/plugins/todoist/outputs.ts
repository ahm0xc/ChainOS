import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const taskIdExample = "6XR4GqQQCW6Gv9h4";
const projectIdExample = "6XGgm6PHrGgMpCFX";
const sectionIdExample = "6fFPHV272WWh3gpW";
const userIdExample = "2671355";
const timeExample = "2026-12-01T09:30:00.000000Z";

const hasMore = out.boolean("Whether Todoist has more than were returned.");

const taskFields = {
  id: out.nullable(out.string("The ID of the task.", taskIdExample)),
  content: out.string("The name of the task.", "Buy milk"),
  description: out.string("The description of the task."),
  url: out.nullable(
    out.string(
      "The link to the task in Todoist.",
      `https://app.todoist.com/app/task/${taskIdExample}`,
    ),
  ),
  projectId: out.nullable(out.string("The ID of the project it is in.", projectIdExample)),
  sectionId: out.nullable(out.string("The ID of the section it is in.", sectionIdExample)),
  parentId: out.nullable(out.string("The ID of the task it is a sub-task of.", taskIdExample)),
  priority: out.number(
    "The priority as Todoist shows it, where 1 is the most urgent and 4 is none.",
    4,
  ),
  labels: out.list(out.string(), "The names of the task's labels."),
  due: out.nullable(
    out.object(
      {
        date: out.nullable(
          out.string("The date, with the time when the task has one.", "2026-12-02T09:00:00Z"),
        ),
        hasTime: out.boolean("Whether the task is due at a time and not only on a day."),
        text: out.nullable(out.string("The due date as it was typed.", "tomorrow at 9")),
        isRecurring: out.boolean("Whether the task repeats."),
        timeZone: out.nullable(out.string("The time zone of a fixed time.", "Europe/Madrid")),
        language: out.nullable(out.string("The language the due date was typed in.", "en")),
      },
      "When the task is due. Empty when it has no due date.",
    ),
  ),
  deadline: out.nullable(out.string("The deadline of the task.", "2026-12-31")),
  duration: out.nullable(
    out.object(
      {
        amount: out.nullable(out.number("How long the task takes.", 30)),
        unit: out.nullable(out.string("minute or day.", "minute")),
      },
      "How long the task takes. Empty when it has no duration.",
    ),
  ),
  isCompleted: out.boolean("Whether the task is completed."),
  completedAt: out.nullable(out.string("When the task was completed.", timeExample)),
  createdAt: out.nullable(out.string("When the task was added.", timeExample)),
  updatedAt: out.nullable(out.string("When the task was last changed.", timeExample)),
  creatorId: out.nullable(out.string("The ID of the person who added it.", userIdExample)),
  assigneeId: out.nullable(out.string("The ID of the person it is assigned to.", userIdExample)),
  assignerId: out.nullable(out.string("The ID of the person who assigned it.", userIdExample)),
};

const projectFields = {
  id: out.nullable(out.string("The ID of the project.", projectIdExample)),
  name: out.string("The name of the project.", "Shopping"),
  description: out.string("The description of the project."),
  url: out.nullable(
    out.string(
      "The link to the project in Todoist.",
      `https://app.todoist.com/app/project/${projectIdExample}`,
    ),
  ),
  color: out.nullable(out.string("The colour of the project.", "berry_red")),
  parentId: out.nullable(out.string("The ID of the project it sits under.", projectIdExample)),
  viewStyle: out.nullable(out.string("list, board or calendar.", "list")),
  isInbox: out.boolean("Whether this is the Inbox."),
  isFavorite: out.boolean("Whether the project is a favourite."),
  isShared: out.boolean("Whether the project is shared with other people."),
  isArchived: out.boolean("Whether the project is archived."),
  createdAt: out.nullable(out.string("When the project was created.", timeExample)),
  updatedAt: out.nullable(out.string("When the project was last changed.", timeExample)),
};

const sectionFields = {
  id: out.nullable(out.string("The ID of the section.", sectionIdExample)),
  name: out.string("The name of the section.", "Groceries"),
  projectId: out.nullable(out.string("The ID of the project it is in.", projectIdExample)),
  isArchived: out.boolean("Whether the section is archived."),
  createdAt: out.nullable(out.string("When the section was added.", timeExample)),
  updatedAt: out.nullable(out.string("When the section was last changed.", timeExample)),
};

const commentFields = {
  id: out.nullable(out.string("The ID of the comment.", "6X7gfQHG59V8CJJV")),
  content: out.string("The text of the comment."),
  taskId: out.nullable(out.string("The ID of the task it is on.", taskIdExample)),
  projectId: out.nullable(out.string("The ID of the project it is on or in.", projectIdExample)),
  authorId: out.nullable(out.string("The ID of the person who wrote it.", userIdExample)),
  postedAt: out.nullable(out.string("When the comment was posted.", timeExample)),
  attachment: out.nullable(
    out.object(
      {
        name: out.nullable(out.string("The name of the file.", "notes.pdf")),
        url: out.nullable(out.string("The link to the file.")),
        type: out.nullable(out.string("The media type of the file.", "application/pdf")),
        size: out.nullable(out.number("The size of the file in bytes.", 1234)),
      },
      "The file attached to the comment. Empty when it has none.",
    ),
  ),
};

function listOutput(item: OutputShape, things: string, description: string) {
  return out.object(
    {
      count: out.number(`How many ${things} were returned.`, 1),
      hasMore,
      items: out.list(item, `The ${things}.`),
    },
    description,
  );
}

export const taskOutput = out.object(taskFields, "The task.");

export const tasksOutput = listOutput(out.object(taskFields), "tasks", "The tasks that match.");

export const completedTasksOutput = listOutput(
  out.object(taskFields),
  "tasks",
  "The completed tasks in that period.",
);

export const completedOutput = out.object(
  {
    taskId: out.string("The ID of the task.", taskIdExample),
    completed: out.boolean("Always true."),
  },
  "The task that was completed.",
);

export const reopenedOutput = out.object(
  {
    taskId: out.string("The ID of the task.", taskIdExample),
    reopened: out.boolean("Always true."),
  },
  "The task that was reopened.",
);

export const deletedOutput = out.object(
  {
    taskId: out.string("The ID of the task.", taskIdExample),
    deleted: out.boolean("Always true."),
  },
  "The task that was deleted.",
);

export const commentOutput = out.object(commentFields, "The comment.");

export const commentsOutput = listOutput(
  out.object(commentFields),
  "comments",
  "The comments, oldest first.",
);

export const projectOutput = out.object(projectFields, "The project.");

export const projectsOutput = listOutput(
  out.object(projectFields),
  "projects",
  "The projects of the account.",
);

export const sectionOutput = out.object(sectionFields, "The section.");

export const sectionsOutput = listOutput(out.object(sectionFields), "sections", "The sections.");

export const labelsOutput = listOutput(
  out.object({
    id: out.nullable(out.string("The ID of the label.", "2156154810")),
    name: out.string("The name of the label.", "errand"),
    color: out.nullable(out.string("The colour of the label.", "charcoal")),
    isFavorite: out.boolean("Whether the label is a favourite."),
  }),
  "labels",
  "The labels of the account.",
);

export const eventOutput = out.object(
  {
    event: out.nullable(
      out.string("The Todoist event, such as item:added or item:completed.", "item:added"),
    ),
    kind: out.nullable(
      out.string("task, comment, project, section, label, filter or reminder.", "task"),
    ),
    id: out.nullable(
      out.string("The ID of this delivery. Use it to skip repeats.", "4e2b9a1c7d6f"),
    ),
    triggeredAt: out.nullable(out.string("When the event happened.", timeExample)),
    userId: out.nullable(out.string("The ID of the account the event is for.", userIdExample)),
    initiator: out.nullable(
      out.object(
        {
          id: out.nullable(out.string("The ID of the person.", userIdExample)),
          name: out.nullable(out.string("The name of the person.", "Alice")),
          email: out.nullable(out.string("The email of the person.", "alice@example.com")),
        },
        "The person who caused the event.",
      ),
    ),
    task: out.nullable(
      out.object(
        taskFields,
        "The task, for task events and for comments on a task. Empty for other events.",
      ),
    ),
    comment: out.nullable(out.object(commentFields, "The comment, for comment events.")),
    project: out.nullable(out.object(projectFields, "The project, for project events.")),
    section: out.nullable(out.object(sectionFields, "The section, for section events.")),
    previous: out.nullable(
      out.object(taskFields, "The task as it was before, when Todoist sends it with an update."),
    ),
    changed: out.list(
      out.string(),
      "The fields of the task that differ from previous, such as content or due.",
    ),
    updateIntent: out.nullable(
      out.string(
        "Why Todoist sent an update, such as item_updated or item_completed.",
        "item_updated",
      ),
    ),
    payload: out.record("Everything Todoist sent, unchanged.", {
      event_name: out.optional(out.string("The Todoist event.", "item:added")),
      event_data: out.optional(out.record("The task, comment or other object the event is about.")),
    }),
  },
  "The Todoist event that started the workflow.",
);
