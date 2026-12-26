import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { jqlTextOf, namesOf, optionalText, projectRefOf } from "./input.ts";
import { commentOf, issueOf, personOf } from "./shape.ts";

export const eventPresets = [
  "issue_created",
  "issue_updated",
  "issue_status_changed",
  "issue_assigned",
  "issue_deleted",
  "issue_any",
  "comment_created",
  "comment_updated",
  "comment_deleted",
  "all",
] as const;

type EventPreset = (typeof eventPresets)[number];

const issueCreated = "jira:issue_created";
const issueUpdated = "jira:issue_updated";
const issueDeleted = "jira:issue_deleted";

const presetEvents: Record<EventPreset, string[]> = {
  issue_created: [issueCreated],
  issue_updated: [issueUpdated],
  issue_status_changed: [issueUpdated],
  issue_assigned: [issueCreated, issueUpdated],
  issue_deleted: [issueDeleted],
  issue_any: [issueCreated, issueUpdated, issueDeleted],
  comment_created: ["comment_created"],
  comment_updated: ["comment_updated"],
  comment_deleted: ["comment_deleted"],
  all: [
    issueCreated,
    issueUpdated,
    issueDeleted,
    "comment_created",
    "comment_updated",
    "comment_deleted",
  ],
};

const signaturePattern = /^sha256=([0-9a-f]{64})$/i;

export async function signatureOf(secret: string, text: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, encoder.encode(text));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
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
  secret: string | null,
) {
  if (!secret) return "This workflow has no webhook secret. Turn the workflow off and on again.";
  const received = request.headers["x-hub-signature"];
  if (!received) return "The request has no Jira signature.";
  const hex = signaturePattern.exec(received.trim())?.[1];
  if (!hex) return "The Jira signature is not a SHA-256 signature.";
  const expected = await signatureOf(secret, request.text);
  return isSame(hex.toLowerCase(), expected)
    ? null
    : "The signature does not match the webhook this workflow set up.";
}

export function eventsOf(preset: EventPreset) {
  return presetEvents[preset];
}

export function filterOf(projects: JsonValue, jql: JsonValue) {
  const keys = namesOf(projects).map((project) => jqlTextOf(projectRefOf(project)));
  const written = optionalText(jql);
  const parts = [
    ...(keys.length > 0 ? [`project in (${keys.join(", ")})`] : []),
    ...(written ? [keys.length > 0 ? `(${written})` : written] : []),
  ];
  return parts.join(" AND ");
}

// A change names its new text toString, which every object already has as a method.
function ownOf(record: JsonRecord, key: string): JsonValue {
  return Object.hasOwn(record, key) ? (record[key] ?? null) : null;
}

function changesOf(body: JsonRecord) {
  return listOf(recordOf(body.changelog)?.items).filter(isRecord);
}

function hasChanged(body: JsonRecord, field: string) {
  return changesOf(body).some((item) => stringOf(item.field)?.toLowerCase() === field);
}

export function isWanted(preset: EventPreset, body: JsonValue) {
  if (!isRecord(body)) return false;
  const event = stringOf(body.webhookEvent) ?? "";
  if (!presetEvents[preset].includes(event)) return false;
  if (preset === "issue_status_changed") return hasChanged(body, "status");
  if (preset !== "issue_assigned") return true;
  if (event === issueUpdated) {
    return changesOf(body).some(
      (item) => stringOf(item.field)?.toLowerCase() === "assignee" && item.to != null,
    );
  }
  return isRecord(recordOf(recordOf(body.issue)?.fields)?.assignee);
}

function actionOf(event: string) {
  return event.replace(/^.*_/, "");
}

function timeOf(value: JsonValue | undefined) {
  const time = numberOf(value);
  return time === null ? null : new Date(time).toISOString();
}

export function eventPayloadOf(body: JsonValue, headers: Record<string, string>): JsonValue {
  if (!isRecord(body) || typeof body.webhookEvent !== "string") {
    throw new Error("The request is not a Jira event.");
  }
  const event = body.webhookEvent;
  const issue = issueOf(body.issue);
  const rawComment = recordOf(body.comment);
  const comment = commentOf(rawComment, stringOf(issue?.key));
  const changes = changesOf(body).map((item) => ({
    field: stringOf(item.field),
    from: stringOf(item.from),
    fromText: stringOf(item.fromString),
    to: stringOf(item.to),
    toText: stringOf(ownOf(item, "toString")),
  }));
  return {
    id: headers["x-atlassian-webhook-identifier"] ?? null,
    event,
    action: actionOf(event),
    type: stringOf(body.issue_event_type_name),
    actor: personOf(body.user ?? rawComment?.updateAuthor ?? rawComment?.author),
    issue,
    comment,
    changed: changes.map((change) => change.field).filter((field) => field !== null),
    changes,
    createdAt: timeOf(body.timestamp),
    payload: body,
  };
}
