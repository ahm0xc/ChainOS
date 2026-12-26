import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { idTextOf, isRecord, listOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { isoOf, shapeComment, shapeUser } from "./shape.ts";

export const eventPresets = [
  "task_created",
  "task_updated",
  "task_status_changed",
  "task_assigned",
  "task_due_changed",
  "task_moved",
  "task_deleted",
  "comment_posted",
  "task_any",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

export const scopes = ["workspace", "space", "folder", "list", "task"] as const;

const taskEvents = [
  "taskCreated",
  "taskUpdated",
  "taskDeleted",
  "taskPriorityUpdated",
  "taskStatusUpdated",
  "taskAssigneeUpdated",
  "taskDueDateUpdated",
  "taskTagUpdated",
  "taskMoved",
  "taskCommentPosted",
  "taskCommentUpdated",
  "taskTimeEstimateUpdated",
  "taskTimeTrackedUpdated",
];

export const eventNames = [
  ...taskEvents,
  "listCreated",
  "listUpdated",
  "listDeleted",
  "folderCreated",
  "folderUpdated",
  "folderDeleted",
  "spaceCreated",
  "spaceUpdated",
  "spaceDeleted",
  "goalCreated",
  "goalUpdated",
  "goalDeleted",
  "keyResultCreated",
  "keyResultUpdated",
  "keyResultDeleted",
];

// ClickUp sends taskUpdated next to the event of its own that a change of these fields has.
const echoedFields = [
  "status",
  "assignee_add",
  "assignee_rem",
  "comment",
  "due_date",
  "priority",
  "tag",
  "tag_removed",
  "section_moved",
  "time_estimate",
  "time_spent",
];

const presetEvents: Record<Exclude<EventPreset, "custom">, string[]> = {
  task_created: ["taskCreated"],
  task_updated: ["taskUpdated"],
  task_status_changed: ["taskStatusUpdated"],
  task_assigned: ["taskAssigneeUpdated"],
  task_due_changed: ["taskDueDateUpdated"],
  task_moved: ["taskMoved"],
  task_deleted: ["taskDeleted"],
  comment_posted: ["taskCommentPosted"],
  task_any: taskEvents,
};

async function hmacHexOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, encoder.encode(content));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function signatureOf(secret: string, text: string) {
  return hmacHexOf(secret, text);
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  secret: string,
) {
  const received = request.headers["x-signature"];
  if (!received) return "The request has no ClickUp signature.";
  const expected = await signatureOf(secret, request.text);
  return isSame(received.trim().toLowerCase(), expected)
    ? null
    : "The signature does not match the webhook this workflow set up.";
}

export function eventsOf(preset: EventPreset, custom: JsonValue) {
  if (preset !== "custom") return presetEvents[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one event.");
  if (names.includes("*")) return ["*"];
  const events = names.map((name) => {
    const event = eventNames.find((item) => item.toLowerCase() === name.toLowerCase());
    if (!event) {
      throw new Error(
        `${name} is not a ClickUp event. Use names such as taskCreated, taskStatusUpdated or listCreated, one per line.`,
      );
    }
    return event;
  });
  return [...new Set(events)];
}

export function isWantedEvent(body: JsonValue, events: string[]) {
  const event = isRecord(body) ? stringOf(body.event) : null;
  if (!event) return false;
  return events.includes("*") || events.includes(event);
}

function historyOf(body: JsonValue) {
  return isRecord(body) ? listOf(body.history_items).filter(isRecord) : [];
}

function statusNameOf(value: JsonValue | undefined) {
  return isRecord(value) ? stringOf(value.status) : stringOf(value);
}

function statusChangeOf(items: JsonRecord[]) {
  const item = items.find((entry) => entry.field === "status");
  if (!item) return null;
  return {
    from: statusNameOf(item.before),
    to: statusNameOf(item.after),
    type: stringOf(recordOf(item.after).type) ?? stringOf(recordOf(item.data).status_type),
  };
}

export function isWantedStatus(body: JsonValue, wanted: JsonValue) {
  const names = textOf(wanted ?? "")
    .split(/[\n,]/)
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) return true;
  const status = statusChangeOf(historyOf(body))?.to?.toLowerCase();
  return Boolean(status && names.includes(status));
}

// With several events on one webhook, the taskUpdated that repeats a more exact event is dropped
// so the run starts from the exact one.
export function isEcho(body: JsonValue, events: string[]) {
  if (!isRecord(body) || body.event !== "taskUpdated") return false;
  if (events.length === 1 && events[0] !== "*") return false;
  const field = stringOf(historyOf(body)[0]?.field);
  return field !== null && echoedFields.includes(field);
}

// A change keeps its history item when ClickUp sends it again after a failed delivery, and when
// it sends it under a second event name.
export function dedupeKeyOf(body: JsonValue) {
  if (!isRecord(body)) return null;
  const id = stringOf(historyOf(body)[0]?.id);
  const webhookId = stringOf(body.webhook_id);
  return id && webhookId ? `${webhookId}:${id}` : null;
}

function changeOf(item: JsonRecord): JsonValue {
  return {
    id: stringOf(item.id),
    field: stringOf(item.field),
    before: item.before ?? null,
    after: item.after ?? null,
    at: isoOf(item.date),
  };
}

export function eventPayloadOf(body: JsonValue): JsonValue {
  if (!isRecord(body) || !stringOf(body.event)) {
    throw new Error("The request is not a ClickUp event.");
  }
  const items = historyOf(body);
  const first = items[0];
  const commented = items.find((item) => isRecord(item.comment));
  const taskId = stringOf(body.task_id);
  return {
    id: stringOf(first?.id),
    event: stringOf(body.event),
    taskId,
    listId: idTextOf(body.list_id),
    folderId: idTextOf(body.folder_id),
    spaceId: idTextOf(body.space_id),
    webhookId: stringOf(body.webhook_id),
    user: shapeUser(first?.user),
    at: isoOf(first?.date),
    changes: items.map(changeOf),
    status: statusChangeOf(items),
    comment: commented ? shapeComment(commented.comment, taskId) : null,
    payload: body,
  };
}
