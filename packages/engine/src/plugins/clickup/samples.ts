import type { JsonRecord } from "./api.ts";
import {
  shapeComment,
  shapeField,
  shapeFolder,
  shapeList,
  shapeMember,
  shapeSpace,
  shapeTask,
  shapeWorkspace,
} from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

const taskId = "86a1b2c3d";

const listId = "901234567";

const folderId = "90123456";

const spaceId = "9012345";

const workspaceId = "9012345678";

const fieldId = "03efda77-c7a0-42d3-8afd-fd546353c2f5";

const optionId = "4a5b6c7d-0e1f-4a2b-8c3d-9e0f1a2b3c4d";

const commentId = "90120012345678";

const createdAt = "1796113200000";

const updatedAt = "1796117400000";

const rawUser: JsonRecord = {
  id: 183,
  username: "Ada Lovelace",
  email: "ada@example.com",
  color: "#7b68ee",
  initials: "AL",
  profilePicture: null,
};

const rawStatuses = [
  { status: "to do", type: "open", color: "#d3d3d3", orderindex: 0 },
  { status: "in progress", type: "custom", color: "#4194f6", orderindex: 1 },
  { status: "complete", type: "closed", color: "#6bc950", orderindex: 2 },
];

const rawField: JsonRecord = {
  id: fieldId,
  name: "Stage",
  type: "drop_down",
  type_config: {
    options: [
      { id: optionId, name: "Review", color: "#ff7800", orderindex: 0 },
      {
        id: "7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e",
        name: "Shipped",
        color: "#6bc950",
        orderindex: 1,
      },
    ],
  },
  date_created: createdAt,
  hide_from_guests: false,
  required: false,
};

const rawTask: JsonRecord = {
  id: taskId,
  custom_id: null,
  name: "Write the release notes",
  text_content: "Cover the new plugins.",
  description: "Cover the new plugins.",
  status: { status: "in progress", type: "custom", color: "#4194f6", orderindex: 1 },
  date_created: createdAt,
  date_updated: updatedAt,
  date_closed: null,
  date_done: null,
  archived: false,
  creator: rawUser,
  assignees: [rawUser],
  tags: [{ name: "release", tag_fg: "#ffffff", tag_bg: "#7b68ee" }],
  parent: null,
  priority: { id: "2", priority: "high", color: "#ffcc00", orderindex: "2" },
  due_date: "1796374800000",
  start_date: null,
  points: null,
  time_estimate: 5400000,
  time_spent: 0,
  custom_fields: [{ ...rawField, value: 0 }],
  team_id: workspaceId,
  url: `https://app.clickup.com/t/${taskId}`,
  list: { id: listId, name: "Launch", access: true },
  folder: { id: folderId, name: "Campaigns", hidden: false, access: true },
  space: { id: spaceId },
};

const rawList: JsonRecord = {
  id: listId,
  name: "Launch",
  content: "Everything for the launch.",
  task_count: 8,
  archived: false,
  due_date: null,
  start_date: null,
  folder: { id: folderId, name: "Campaigns", hidden: false, access: true },
  space: { id: spaceId, name: "Marketing", access: true },
  statuses: rawStatuses,
};

const rawFolder: JsonRecord = {
  id: folderId,
  name: "Campaigns",
  hidden: false,
  archived: false,
  task_count: "24",
  space: { id: spaceId, name: "Marketing" },
  lists: [rawList],
};

const rawSpace: JsonRecord = {
  id: spaceId,
  name: "Marketing",
  private: false,
  archived: false,
  color: "#7b68ee",
  statuses: rawStatuses,
};

const rawWorkspace: JsonRecord = {
  id: workspaceId,
  name: "Acme",
  color: "#7b68ee",
  avatar: null,
  members: [{ user: { ...rawUser, role: 1 } }],
};

const rawComment: JsonRecord = {
  id: commentId,
  comment: [{ text: "Ready for review." }],
  comment_text: "Ready for review.",
  user: rawUser,
  resolved: false,
  assignee: null,
  reply_count: 0,
  date: updatedAt,
};

const task = shapeTask(rawTask);

const comment = shapeComment(rawComment, taskId);

const event = eventPayloadOf({
  event: "taskStatusUpdated",
  history_items: [
    {
      id: "2800763136717140857",
      type: 1,
      date: updatedAt,
      field: "status",
      parent_id: listId,
      data: { status_type: "custom" },
      source: null,
      user: rawUser,
      before: { status: "to do", color: "#d3d3d3", orderindex: 0, type: "open" },
      after: { status: "in progress", color: "#4194f6", orderindex: 1, type: "custom" },
    },
  ],
  task_id: taskId,
  webhook_id: "7fa3ec74-69a8-4530-a251-8a13730bd204",
});

export const clickupSamples = {
  event,
  task,
  tasks: { count: 1, hasMore: false, items: [task] },
  deleted: { taskId, deleted: true },
  workspaces: { count: 1, hasMore: false, items: [shapeWorkspace(rawWorkspace)] },
  members: {
    count: 1,
    hasMore: false,
    items: [shapeMember({ user: { ...rawUser, role: 1 } }, workspaceId)],
  },
  space: shapeSpace(rawSpace),
  spaces: { count: 1, hasMore: false, items: [shapeSpace(rawSpace)] },
  folder: shapeFolder(rawFolder),
  folders: { count: 1, hasMore: false, items: [shapeFolder(rawFolder)] },
  list: shapeList(rawList),
  lists: { count: 1, hasMore: false, items: [shapeList(rawList)] },
  comment,
  comments: { count: 1, hasMore: false, items: [comment] },
  commentDeleted: { commentId, deleted: true },
  fields: { count: 1, hasMore: false, items: [shapeField(rawField)] },
  fieldSet: { taskId, fieldId, fieldName: "Stage", value: optionId, cleared: false },
};
