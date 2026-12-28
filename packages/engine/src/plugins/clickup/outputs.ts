import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const taskIdExample = "86a1b2c3d";
const listIdExample = "901234567";
const folderIdExample = "90123456";
const spaceIdExample = "9012345";
const workspaceIdExample = "9012345678";
const userIdExample = "183";
const fieldIdExample = "03efda77-c7a0-42d3-8afd-fd546353c2f5";
const timeExample = "2026-12-01T09:30:00.000Z";

const hasMore = out.boolean("Whether ClickUp has more than were returned.");

const userFields = {
  id: out.nullable(out.string("The ID of the person.", userIdExample)),
  name: out.nullable(out.string("The name of the person.", "Ada Lovelace")),
  email: out.nullable(out.string("The email address of the person.", "ada@example.com")),
  initials: out.nullable(out.string("The initials of the person.", "AL")),
  color: out.nullable(out.string("The colour of the person's avatar.", "#7b68ee")),
  avatarUrl: out.nullable(out.string("The link to the person's picture.")),
};

const person = (description: string) => out.nullable(out.object(userFields, description));

const statusFields = {
  name: out.nullable(out.string("The name of the status.", "in progress")),
  type: out.nullable(out.string("open, custom, done or closed.", "custom")),
  color: out.nullable(out.string("The colour of the status.", "#d3d3d3")),
};

const taskFields = {
  id: out.nullable(out.string("The ID of the task.", taskIdExample)),
  customId: out.nullable(out.string("The custom task ID, when the Space uses them.", "DEV-42")),
  name: out.string("The name of the task.", "Write the release notes"),
  description: out.string("The description, as plain text."),
  markdownDescription: out.nullable(
    out.string("The description as Markdown, when the node asked for it."),
  ),
  url: out.nullable(
    out.string("The link to the task in ClickUp.", `https://app.clickup.com/t/${taskIdExample}`),
  ),
  status: out.nullable(out.object(statusFields, "The status of the task.")),
  priority: out.nullable(out.string("urgent, high, normal or low. Empty for none.", "high")),
  isClosed: out.boolean("Whether the task is closed."),
  isArchived: out.boolean("Whether the task is archived."),
  assignees: out.list(out.object(userFields), "The people the task is assigned to."),
  creator: person("The person who created the task."),
  tags: out.list(out.string(), "The names of the task's tags."),
  dueDate: out.nullable(out.string("When the task is due.", timeExample)),
  startDate: out.nullable(out.string("When the task starts.", timeExample)),
  createdAt: out.nullable(out.string("When the task was created.", timeExample)),
  updatedAt: out.nullable(out.string("When the task was last changed.", timeExample)),
  closedAt: out.nullable(out.string("When the task was closed.", timeExample)),
  doneAt: out.nullable(out.string("When the task was done.", timeExample)),
  timeEstimateMinutes: out.nullable(out.number("The time estimate, in minutes.", 90)),
  timeSpentMinutes: out.nullable(out.number("The time tracked, in minutes.", 45)),
  points: out.nullable(out.number("The sprint points of the task.", 3)),
  parentId: out.nullable(out.string("The ID of the task it is a subtask of.", taskIdExample)),
  listId: out.nullable(out.string("The ID of the list it is in.", listIdExample)),
  listName: out.nullable(out.string("The name of the list it is in.", "Launch")),
  folderId: out.nullable(out.string("The ID of the folder it is in.", folderIdExample)),
  spaceId: out.nullable(out.string("The ID of the space it is in.", spaceIdExample)),
  workspaceId: out.nullable(out.string("The ID of the Workspace it is in.", workspaceIdExample)),
  customFields: out.list(
    out.object({
      id: out.nullable(out.string("The ID of the custom field.", fieldIdExample)),
      name: out.string("The name of the custom field.", "Stage"),
      type: out.nullable(out.string("The type of the field, such as drop_down.", "drop_down")),
      value: out.unknown("The value. A dropdown gives the name of its option."),
    }),
    "The custom fields of the task, set or not.",
  ),
  fields: out.record("The custom field values by field name."),
  subtaskIds: out.list(out.string(), "The IDs of the subtasks, when the node asked for them."),
};

const workspaceFields = {
  id: out.nullable(out.string("The ID of the Workspace.", workspaceIdExample)),
  name: out.string("The name of the Workspace.", "Acme"),
  color: out.nullable(out.string("The colour of the Workspace.", "#7b68ee")),
  avatarUrl: out.nullable(out.string("The link to the Workspace's picture.")),
  memberCount: out.number("How many people are in the Workspace.", 12),
};

const statuses = out.list(out.object(statusFields), "The statuses tasks can have here.");

const spaceFields = {
  id: out.nullable(out.string("The ID of the space.", spaceIdExample)),
  name: out.string("The name of the space.", "Marketing"),
  isPrivate: out.boolean("Whether the space is private."),
  isArchived: out.boolean("Whether the space is archived."),
  color: out.nullable(out.string("The colour of the space.", "#7b68ee")),
  statuses,
};

const folderFields = {
  id: out.nullable(out.string("The ID of the folder.", folderIdExample)),
  name: out.string("The name of the folder.", "Campaigns"),
  isHidden: out.boolean("Whether ClickUp hides the folder, as it does for lists without one."),
  isArchived: out.boolean("Whether the folder is archived."),
  taskCount: out.nullable(out.number("How many tasks are in the folder.", 24)),
  spaceId: out.nullable(out.string("The ID of the space it is in.", spaceIdExample)),
  spaceName: out.nullable(out.string("The name of the space it is in.", "Marketing")),
  lists: out.list(
    out.object({
      id: out.nullable(out.string("The ID of the list.", listIdExample)),
      name: out.string("The name of the list.", "Launch"),
    }),
    "The lists in the folder.",
  ),
};

const listFields = {
  id: out.nullable(out.string("The ID of the list.", listIdExample)),
  name: out.string("The name of the list.", "Launch"),
  description: out.string("The description of the list."),
  taskCount: out.nullable(out.number("How many tasks are in the list.", 8)),
  folderId: out.nullable(out.string("The ID of the folder it is in.", folderIdExample)),
  folderName: out.nullable(out.string("The name of the folder it is in.", "Campaigns")),
  spaceId: out.nullable(out.string("The ID of the space it is in.", spaceIdExample)),
  spaceName: out.nullable(out.string("The name of the space it is in.", "Marketing")),
  isArchived: out.boolean("Whether the list is archived."),
  dueDate: out.nullable(out.string("When the list is due.", timeExample)),
  startDate: out.nullable(out.string("When the list starts.", timeExample)),
  statuses,
};

const commentFields = {
  id: out.nullable(out.string("The ID of the comment.", "90120012345678")),
  text: out.string("The comment, as plain text.", "Ready for review."),
  taskId: out.nullable(out.string("The ID of the task it is on.", taskIdExample)),
  author: person("The person who wrote it."),
  assignee: person("The person the comment is assigned to."),
  isResolved: out.boolean("Whether the comment is resolved."),
  replyCount: out.number("How many replies the comment has.", 0),
  postedAt: out.nullable(out.string("When the comment was posted.", timeExample)),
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

export const deletedOutput = out.object(
  {
    taskId: out.string("The ID of the task.", taskIdExample),
    deleted: out.boolean("Always true."),
  },
  "The task that was deleted.",
);

export const workspacesOutput = listOutput(
  out.object(workspaceFields),
  "Workspaces",
  "The Workspaces the token can reach.",
);

export const membersOutput = listOutput(
  out.object({
    ...userFields,
    role: out.nullable(out.number("1 for owner, 2 for admin, 3 for member and 4 for guest.", 3)),
    workspaceId: out.nullable(out.string("The ID of the Workspace.", workspaceIdExample)),
  }),
  "people",
  "The people in the Workspace.",
);

export const spaceOutput = out.object(spaceFields, "The space.");

export const spacesOutput = listOutput(
  out.object(spaceFields),
  "spaces",
  "The spaces of the Workspace.",
);

export const folderOutput = out.object(folderFields, "The folder.");

export const foldersOutput = listOutput(
  out.object(folderFields),
  "folders",
  "The folders of the space.",
);

export const oneListOutput = out.object(listFields, "The list.");

export const listsOutput = listOutput(out.object(listFields), "lists", "The lists.");

export const commentOutput = out.object(commentFields, "The comment.");

export const commentsOutput = listOutput(
  out.object(commentFields),
  "comments",
  "The comments, newest first.",
);

export const commentDeletedOutput = out.object(
  {
    commentId: out.string("The ID of the comment.", "90120012345678"),
    deleted: out.boolean("Always true."),
  },
  "The comment that was deleted.",
);

export const fieldsOutput = listOutput(
  out.object({
    id: out.nullable(out.string("The ID of the custom field.", fieldIdExample)),
    name: out.string("The name of the custom field.", "Stage"),
    type: out.nullable(out.string("The type of the field, such as drop_down.", "drop_down")),
    isRequired: out.boolean("Whether tasks must fill the field in."),
    options: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the option.", fieldIdExample)),
        name: out.nullable(out.string("The name of the option.", "Review")),
        color: out.nullable(out.string("The colour of the option.", "#ff7800")),
      }),
      "The options of a dropdown or labels field.",
    ),
    createdAt: out.nullable(out.string("When the field was created.", timeExample)),
  }),
  "custom fields",
  "The custom fields tasks in the list can have.",
);

export const fieldSetOutput = out.object(
  {
    taskId: out.string("The ID of the task.", taskIdExample),
    fieldId: out.string("The ID of the custom field.", fieldIdExample),
    fieldName: out.nullable(out.string("The name of the custom field.", "Stage")),
    value: out.unknown("The value that was sent to ClickUp. Empty when the field was cleared."),
    cleared: out.boolean("Whether the value was removed."),
  },
  "The custom field that was changed.",
);

export const eventOutput = out.object(
  {
    id: out.nullable(
      out.string("The ID of the change. Use it to skip repeats.", "2800763136717140857"),
    ),
    event: out.nullable(
      out.string("The ClickUp event, such as taskCreated or taskStatusUpdated.", "taskCreated"),
    ),
    taskId: out.nullable(out.string("The ID of the task, for task events.", taskIdExample)),
    listId: out.nullable(out.string("The ID of the list, for list events.", listIdExample)),
    folderId: out.nullable(out.string("The ID of the folder, for folder events.", folderIdExample)),
    spaceId: out.nullable(out.string("The ID of the space, for space events.", spaceIdExample)),
    webhookId: out.nullable(out.string("The ID of the ClickUp webhook that sent the event.")),
    user: person("The person who made the change."),
    at: out.nullable(out.string("When the change happened.", timeExample)),
    changes: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the change.", "2800763136717140857")),
        field: out.nullable(
          out.string("What changed, such as status, assignee_add, due_date or comment.", "status"),
        ),
        before: out.unknown("The value before the change."),
        after: out.unknown("The value after the change."),
        at: out.nullable(out.string("When the change happened.", timeExample)),
      }),
      "What changed, as ClickUp recorded it in the task's history.",
    ),
    status: out.nullable(
      out.object(
        {
          from: out.nullable(out.string("The name of the status before.", "to do")),
          to: out.nullable(out.string("The name of the status now.", "in progress")),
          type: out.nullable(out.string("open, custom, done or closed.", "custom")),
        },
        "The status change, when the status changed. Empty otherwise.",
      ),
    ),
    comment: out.nullable(out.object(commentFields, "The comment, for comment events.")),
    payload: out.record("Everything ClickUp sent, unchanged.", {
      event: out.optional(out.string("The ClickUp event.", "taskCreated")),
      task_id: out.optional(out.string("The ID of the task.", taskIdExample)),
    }),
  },
  "The ClickUp event that started the workflow.",
);
