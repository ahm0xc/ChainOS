import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { isRecord, listOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { idOf, isBlank, labelsOf, linkedIdOf } from "./input.ts";
import { shapeComment, shapeProject, shapeSection, shapeTask } from "./shape.ts";

export const eventPresets = [
  "all",
  "task_added",
  "task_completed",
  "task_updated",
  "tasks",
  "comment_added",
  "projects",
  "sections",
  "reminders",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetPatterns: Record<Exclude<EventPreset, "all" | "custom">, string[]> = {
  task_added: ["item:added"],
  task_completed: ["item:completed"],
  task_updated: ["item:updated"],
  tasks: ["item:*"],
  comment_added: ["note:added"],
  projects: ["project:*"],
  sections: ["section:*"],
  reminders: ["reminder:fired"],
};

const kinds: Record<string, string> = {
  item: "task",
  note: "comment",
  project: "project",
  section: "section",
  label: "label",
  filter: "filter",
  reminder: "reminder",
};

const eventPattern = /^[a-z_]+:(\*|[a-z_]+)$/;

const ignoredChanges = ["updatedAt", "url"];

export function clientSecretOf(installed: InstallValues | null | undefined) {
  return (installed?.clientSecret ?? "").trim() || null;
}

export async function signatureOf(clientSecret: string, text: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(clientSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
  return btoa(String.fromCharCode(...bytes));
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
  clientSecret: string,
) {
  const received = request.headers["x-todoist-hmac-sha256"];
  if (!received) return "The request has no Todoist signature.";
  const expected = await signatureOf(clientSecret, request.text);
  return isSame(received.trim(), expected)
    ? null
    : "The signature does not match the client secret in the Todoist app plugin.";
}

export function eventPatternsOf(preset: EventPreset, custom: JsonValue) {
  if (preset === "all") return ["*"];
  if (preset !== "custom") return presetPatterns[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one event.");
  const invalid = names.find((name) => !eventPattern.test(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not a Todoist event. Use names such as item:added or note:*, one per line.`,
    );
  }
  return [...new Set(names)];
}

export function isWantedEvent(name: string | null, patterns: string[]) {
  if (!name) return false;
  return patterns.some((pattern) => {
    if (pattern === "*") return true;
    if (pattern.endsWith(":*")) return name.startsWith(pattern.slice(0, -1));
    return name === pattern;
  });
}

function kindOf(name: string | null) {
  return kinds[(name ?? "").split(":")[0] ?? ""] ?? null;
}

function dataOf(body: JsonValue): JsonRecord {
  return isRecord(body) && isRecord(body.event_data) ? body.event_data : {};
}

// A comment event carries its task under item, so a project or label filter reads from there.
function taskOf(body: JsonValue): JsonRecord | null {
  const kind = isRecord(body) ? kindOf(stringOf(body.event_name)) : null;
  const data = dataOf(body);
  if (kind === "task") return data;
  if (kind === "comment" && isRecord(data.item)) return data.item;
  return null;
}

export function projectFilterOf(value: JsonValue) {
  return isBlank(value) ? null : idOf(value, "project");
}

// Stricter than the run-time reading, which would take a one-word name for an ID and then match
// nothing. Some 16-character IDs lack one of the letter cases, so only a digit is asked for.
export function isProjectReference(text: string) {
  return linkedIdOf(text) !== null || /^\d+$/.test(text) || /^(?=.*\d)[A-Za-z0-9]{16}$/.test(text);
}

// An app's webhook carries the events of everyone who authorized it. The connected account is
// saved as "name (user 123)"; connections made before that have no ID and are not narrowed.
export function isForAccount(body: JsonValue, account: string | undefined) {
  const connected = /\(user (\w+)\)$/.exec(account ?? "")?.[1];
  const recipient = isRecord(body) ? textOf(body.user_id ?? "") : "";
  return !connected || recipient === connected;
}

export function isInProject(body: JsonValue, projectId: string | null) {
  if (!projectId) return true;
  const kind = isRecord(body) ? kindOf(stringOf(body.event_name)) : null;
  const data = dataOf(body);
  const candidates = [
    kind === "project" ? data.id : null,
    data.project_id,
    taskOf(body)?.project_id,
  ];
  return candidates.some((candidate) => candidate === projectId);
}

export function hasLabel(body: JsonValue, value: JsonValue) {
  const wanted = labelsOf(value).map((label) => label.toLowerCase());
  if (wanted.length === 0) return true;
  const labels = listOf(taskOf(body)?.labels).map((label) => textOf(label).toLowerCase());
  return wanted.some((label) => labels.includes(label));
}

function initiatorOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    id: stringOf(value.id),
    name: stringOf(value.full_name),
    email: stringOf(value.email),
  };
}

function changedOf(current: JsonRecord, previous: JsonRecord) {
  return Object.keys(current).filter(
    (key) =>
      !ignoredChanges.includes(key) &&
      JSON.stringify(current[key]) !== JSON.stringify(previous[key]),
  );
}

export function eventPayloadOf(body: JsonValue, deliveryId: string | null): JsonValue {
  if (!isRecord(body)) throw new Error("The request is not a Todoist event.");
  const event = stringOf(body.event_name);
  const kind = kindOf(event);
  const data = dataOf(body);
  const extra = isRecord(body.event_data_extra) ? body.event_data_extra : {};
  const linked = taskOf(body);
  const task = linked ? shapeTask(linked) : null;
  const previous = kind === "task" && isRecord(extra.old_item) ? shapeTask(extra.old_item) : null;
  return {
    event,
    kind,
    id: deliveryId,
    triggeredAt: stringOf(body.triggered_at),
    userId: stringOf(body.user_id),
    initiator: initiatorOf(body.initiator),
    task,
    comment: kind === "comment" ? shapeComment(data) : null,
    project: kind === "project" ? shapeProject(data) : null,
    section: kind === "section" ? shapeSection(data) : null,
    previous,
    changed: task && previous ? changedOf(task, previous) : [],
    updateIntent: stringOf(extra.update_intent),
    payload: body,
  };
}
