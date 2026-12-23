import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { addressOf, metaOf, timeOf } from "./shape.ts";

export const deploymentEvents = [
  "succeeded",
  "error",
  "created",
  "canceled",
  "finished",
  "promoted",
  "rollback",
  "all",
] as const;

type DeploymentEvent = (typeof deploymentEvents)[number];

const deploymentEventTypes: Record<DeploymentEvent, string[]> = {
  succeeded: ["deployment.succeeded"],
  error: ["deployment.error"],
  created: ["deployment.created"],
  canceled: ["deployment.canceled"],
  finished: ["deployment.succeeded", "deployment.error", "deployment.canceled"],
  promoted: ["deployment.promoted"],
  rollback: ["deployment.rollback"],
  all: [
    "deployment.created",
    "deployment.succeeded",
    "deployment.error",
    "deployment.canceled",
    "deployment.promoted",
    "deployment.rollback",
  ],
};

export const eventPresets = [
  "projects",
  "env_variables",
  "project_domains",
  "domains",
  "flags",
  "firewall",
  "alerts",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetEventTypes: Record<Exclude<EventPreset, "custom">, string[]> = {
  projects: ["project.created", "project.removed", "project.renamed"],
  env_variables: [
    "project.env-variable.created",
    "project.env-variable.updated",
    "project.env-variable.deleted",
  ],
  project_domains: [
    "project.domain.created",
    "project.domain.updated",
    "project.domain.deleted",
    "project.domain.verified",
    "project.domain.unverified",
    "project.domain.moved",
  ],
  domains: [
    "domain.created",
    "domain.auto-renew.changed",
    "domain.certificate.add",
    "domain.certificate.add.failed",
    "domain.certificate.deleted",
    "domain.certificate.renew",
    "domain.certificate.renew.failed",
    "domain.dns.records.changed",
    "domain.renewal",
    "domain.renewal.failed",
    "domain.transfer-in.started",
    "domain.transfer-in.completed",
    "domain.transfer-in.failed",
  ],
  flags: [
    "flag.created",
    "flag.updated",
    "flag.deleted",
    "flag.segment.created",
    "flag.segment.updated",
    "flag.segment.deleted",
  ],
  firewall: ["firewall.attack"],
  alerts: ["alerts.triggered"],
};

const eventPattern = /^[a-z][a-z-]*(\.[a-z][a-z_-]*)+$/;

const productionOnlyTypes = ["deployment.promoted", "deployment.rollback"];

async function hmacHexOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-1" },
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

export function secretOf(state: JsonValue) {
  return isRecord(state) ? stringOf(state.secret) : null;
}

export function webhookIdOf(state: JsonValue) {
  return isRecord(state) ? stringOf(state.webhookId) : null;
}

// Vercel makes the signing secret when the webhook is created, so it only exists once the
// workflow has been turned on.
export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  state: JsonValue | undefined,
) {
  const secret = secretOf(state ?? null);
  if (!secret) {
    return "This trigger has no Vercel webhook yet. Publish the workflow and turn it on.";
  }
  const received = request.headers["x-vercel-signature"];
  if (!received) return "The request has no Vercel signature.";
  return isSame(received.trim().toLowerCase(), await signatureOf(secret, request.text))
    ? null
    : "The signature does not match the webhook this workflow set up.";
}

export function deploymentEventTypesOf(events: DeploymentEvent) {
  return deploymentEventTypes[events];
}

export function eventTypesOf(preset: EventPreset, custom: JsonValue) {
  if (preset !== "custom") return presetEventTypes[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one event.");
  const invalid = names.find((name) => !eventPattern.test(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not an event. Use names such as deployment.created or project.removed, one per line.`,
    );
  }
  return [...new Set(names)];
}

export function eventTypeOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.type) : null;
}

function idIn(payload: JsonRecord, name: string) {
  const nested = payload[name];
  return (isRecord(nested) ? stringOf(nested.id) : null) ?? stringOf(payload[`${name}Id`]);
}

function payloadOf(body: JsonValue) {
  if (!isRecord(body) || !stringOf(body.type)) {
    throw new Error("The request is not a Vercel event.");
  }
  return { body, payload: isRecord(body.payload) ? body.payload : {} };
}

function summaryOf(body: JsonRecord, payload: JsonRecord): JsonRecord {
  return {
    type: body.type ?? null,
    id: stringOf(body.id),
    eventAt: timeOf(body.createdAt),
    teamId: idIn(payload, "team"),
    userId: idIn(payload, "user"),
    projectId: idIn(payload, "project"),
  };
}

export function eventPayloadOf(request: JsonValue): JsonValue {
  const { body, payload } = payloadOf(request);
  return { ...summaryOf(body, payload), data: payload, event: body };
}

export function targetOf(type: string | null, payload: JsonRecord) {
  if (type && productionOnlyTypes.includes(type)) return "production";
  const deployment = isRecord(payload.deployment) ? payload.deployment : null;
  return stringOf(payload.target) ?? stringOf(deployment?.target) ?? "preview";
}

function deploymentOf(type: string, payload: JsonRecord): JsonRecord {
  const deployment = isRecord(payload.deployment) ? payload.deployment : {};
  const links = isRecord(payload.links) ? payload.links : {};
  const meta = deployment.meta;
  return {
    id: stringOf(deployment.id) ?? stringOf(payload.toDeploymentId),
    name: stringOf(deployment.name),
    url: addressOf(deployment.url ?? payload.toDeploymentUrl),
    inspectorUrl: stringOf(links.deployment),
    target: targetOf(type, payload),
    branch: metaOf(meta, "CommitRef"),
    commitSha: metaOf(meta, "CommitSha"),
    commitMessage: metaOf(meta, "CommitMessage"),
    commitAuthor: metaOf(meta, "CommitAuthorName") ?? metaOf(meta, "CommitAuthorLogin"),
  };
}

export function deploymentPayloadOf(request: JsonValue): JsonValue {
  const { body, payload } = payloadOf(request);
  const type = stringOf(body.type) ?? "";
  return {
    ...summaryOf(body, payload),
    status: type.replace(/^deployment\./, ""),
    deployment: deploymentOf(type, payload),
    data: payload,
    event: body,
  };
}

export function branchPatternsOf(value: JsonValue) {
  const patterns = textOf(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
  return patterns.length > 0 ? patterns : null;
}

function matchesBranch(branch: string | null, patterns: string[] | null) {
  if (!patterns) return true;
  if (!branch) return false;
  return patterns.some((pattern) =>
    pattern.endsWith("*") ? branch.startsWith(pattern.slice(0, -1)) : branch === pattern,
  );
}

export function isWantedDeployment(
  body: JsonValue,
  filter: { types: string[]; target: "any" | "production" | "preview"; branches: string[] | null },
) {
  const type = eventTypeOf(body);
  if (!type || !filter.types.includes(type)) return false;
  const payload = isRecord(body) && isRecord(body.payload) ? body.payload : {};
  const target = targetOf(type, payload);
  if (filter.target === "production" && target !== "production") return false;
  if (filter.target === "preview" && target === "production") return false;
  const deployment = isRecord(payload.deployment) ? payload.deployment : null;
  return matchesBranch(metaOf(deployment?.meta, "CommitRef"), filter.branches);
}
