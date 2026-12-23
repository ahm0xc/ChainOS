import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, recordOf, stringOf } from "./api.ts";
import { commentOf, issueOf } from "./shape.ts";

export const eventPresets = [
  "issue_created",
  "issue_status_changed",
  "issue_completed",
  "issue_assigned",
  "issue_updated",
  "issue_removed",
  "issue_any",
  "comment_created",
  "project_update",
  "project_any",
  "sla",
  "all",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

export const resourceTypes = [
  "Attachment",
  "Comment",
  "Customer",
  "CustomerNeed",
  "Cycle",
  "Document",
  "Initiative",
  "InitiativeUpdate",
  "Issue",
  "IssueLabel",
  "IssueSLA",
  "Project",
  "ProjectLabel",
  "ProjectUpdate",
  "Reaction",
  "Release",
  "ReleaseNote",
  "User",
];

const presetTypes: Record<Exclude<EventPreset, "custom">, string[]> = {
  issue_created: ["Issue"],
  issue_status_changed: ["Issue"],
  issue_completed: ["Issue"],
  issue_assigned: ["Issue"],
  issue_updated: ["Issue"],
  issue_removed: ["Issue"],
  issue_any: ["Issue"],
  comment_created: ["Comment"],
  project_update: ["ProjectUpdate"],
  project_any: ["Project"],
  sla: ["IssueSLA"],
  all: ["Issue", "Comment", "Project", "ProjectUpdate", "Cycle"],
};

const toleranceMs = 5 * 60_000;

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

// Webhooks turned on before secrets were saved with them are signed with one derived from the
// API key.
export function webhookSecretOf(key: string) {
  return hmacHexOf(key, "chainos-linear-webhook");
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
  const received = request.headers["linear-signature"];
  if (!received) return "The request has no Linear signature.";
  const expected = await signatureOf(secret, request.text);
  return isSame(received.toLowerCase(), expected)
    ? null
    : "The signature does not match the webhook this workflow set up.";
}

export function isStale(body: JsonValue, now = Date.now()) {
  const sentAt = isRecord(body) ? body.webhookTimestamp : null;
  return typeof sentAt === "number" && Math.abs(now - sentAt) > toleranceMs;
}

export function resourceTypesOf(preset: EventPreset, custom: JsonValue) {
  if (preset !== "custom") return presetTypes[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one event type.");
  const types = names.map((name) => {
    const type = resourceTypes.find((item) => item.toLowerCase() === name.toLowerCase());
    if (!type) {
      throw new Error(
        `${name} is not an event type. Use names such as Issue, Comment, IssueLabel or Cycle, one per line.`,
      );
    }
    return type;
  });
  return [...new Set(types)];
}

export function isWanted(preset: EventPreset, body: JsonValue) {
  if (!isRecord(body)) return false;
  if (preset === "all" || preset === "custom") return true;
  if (preset === "sla") return isRecord(body.issueData);
  const type = stringOf(body.type);
  const action = stringOf(body.action);
  const data = recordOf(body.data);
  const previous = recordOf(body.updatedFrom);
  if (!data || type !== presetTypes[preset][0]) return false;
  const changed = (field: string) => action === "update" && previous !== null && field in previous;
  if (preset === "issue_created") return action === "create";
  if (preset === "issue_status_changed") return changed("stateId");
  if (preset === "issue_completed") {
    return changed("stateId") && recordOf(data.state)?.type === "completed";
  }
  if (preset === "issue_assigned") {
    return Boolean(data.assigneeId) && (action === "create" || changed("assigneeId"));
  }
  if (preset === "issue_updated") return action === "update";
  if (preset === "issue_removed") return action === "remove";
  if (preset === "comment_created") return action === "create" && Boolean(data.issueId);
  if (preset === "project_update") return action === "create";
  return true;
}

function actorOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    id: stringOf(value.id),
    name: stringOf(value.name),
    email: stringOf(value.email),
    type: stringOf(value.type),
  };
}

export function eventPayloadOf(body: JsonValue, headers: Record<string, string>): JsonValue {
  if (!isRecord(body)) throw new Error("The request is not a Linear event.");
  const event = stringOf(body.type) ?? headers["linear-event"] ?? null;
  const url = stringOf(body.url);
  const data = recordOf(body.data);
  const issueData = recordOf(body.issueData);
  const previous = recordOf(body.updatedFrom);
  return {
    id: headers["linear-delivery"] ?? null,
    event,
    action: stringOf(body.action),
    actor: actorOf(body.actor),
    url,
    createdAt: stringOf(body.createdAt),
    issue: issueData ? issueOf(issueData) : event === "Issue" ? issueOf(data) : null,
    comment: event === "Comment" ? commentOf(data, url) : null,
    changed: Object.keys(previous ?? {}).filter((field) => field !== "updatedAt"),
    previous,
    data: data ?? issueData,
    payload: body,
  };
}
