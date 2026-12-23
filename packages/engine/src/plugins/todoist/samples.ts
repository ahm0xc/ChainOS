import type { JsonRecord } from "./api.ts";
import { shapeComment, shapeLabel, shapeProject, shapeSection, shapeTask } from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

const taskId = "6XR4GqQQCW6Gv9h4";

const projectId = "6XGgm6PHrGgMpCFX";

const sectionId = "6fFPHV272WWh3gpW";

const userId = "2671355";

const addedAt = "2026-11-30T16:20:00.000000Z";

const updatedAt = "2026-12-01T09:30:00.000000Z";

function rawTaskOf(input: {
  id?: string;
  content: string;
  checked?: boolean;
  priority?: number;
  labels?: string[];
}): JsonRecord {
  const checked = input.checked === true;
  return {
    id: input.id ?? taskId,
    user_id: userId,
    project_id: projectId,
    section_id: sectionId,
    parent_id: null,
    content: input.content,
    description: "Oat milk if they have it.",
    priority: input.priority ?? 3,
    labels: input.labels ?? ["errand"],
    due: {
      date: "2026-12-02T09:00:00Z",
      timezone: "Europe/Madrid",
      string: "tomorrow at 10",
      lang: "en",
      is_recurring: false,
    },
    deadline: { date: "2026-12-05", lang: "en" },
    duration: { amount: 30, unit: "minute" },
    checked,
    is_deleted: false,
    added_by_uid: userId,
    assigned_by_uid: null,
    responsible_uid: null,
    added_at: addedAt,
    updated_at: updatedAt,
    completed_at: checked ? updatedAt : null,
  };
}

const rawTask = rawTaskOf({ content: "Buy milk" });

const rawProject: JsonRecord = {
  id: projectId,
  name: "Shopping",
  description: "",
  color: "lime_green",
  parent_id: null,
  view_style: "list",
  inbox_project: false,
  is_favorite: true,
  is_shared: false,
  is_archived: false,
  created_at: "2026-10-12T08:00:00.000000Z",
  updated_at: updatedAt,
};

const rawSection: JsonRecord = {
  id: sectionId,
  project_id: projectId,
  name: "Groceries",
  is_archived: false,
  added_at: "2026-10-12T08:05:00.000000Z",
  updated_at: updatedAt,
};

const rawComment: JsonRecord = {
  id: "6X7gfQHG59V8CJJV",
  item_id: taskId,
  posted_uid: userId,
  content: "The corner shop closes at eight.",
  posted_at: updatedAt,
  file_attachment: null,
};

const task = shapeTask(rawTask);

const completedTask = shapeTask(rawTaskOf({ content: "Buy milk", checked: true }));

const event = eventPayloadOf(
  {
    event_name: "item:added",
    user_id: userId,
    event_data: { ...rawTask, url: `https://app.todoist.com/app/task/${taskId}` },
    initiator: {
      id: userId,
      full_name: "Alice",
      email: "alice@example.com",
      image_id: "ad38375bdb094286af59f1eab36d8f20",
      is_premium: true,
    },
    triggered_at: updatedAt,
    version: "10",
  },
  "b3f6c1d2-7a54-4e19-9c0d-5f2e8a6b4c71",
);

export const todoistSamples = {
  event,
  task,
  tasks: { count: 1, hasMore: false, items: [task] },
  completedTasks: { count: 1, hasMore: false, items: [completedTask] },
  completed: { taskId, completed: true },
  reopened: { taskId, reopened: true },
  deleted: { taskId, deleted: true },
  comment: shapeComment(rawComment, { projectId }),
  comments: { count: 1, hasMore: false, items: [shapeComment(rawComment, { projectId })] },
  project: shapeProject(rawProject),
  projects: { count: 1, hasMore: false, items: [shapeProject(rawProject)] },
  section: shapeSection(rawSection),
  sections: { count: 1, hasMore: false, items: [shapeSection(rawSection)] },
  labels: {
    count: 1,
    hasMore: false,
    items: [
      shapeLabel({ id: "2156154810", name: "errand", color: "charcoal", is_favorite: false }),
    ],
  },
};
