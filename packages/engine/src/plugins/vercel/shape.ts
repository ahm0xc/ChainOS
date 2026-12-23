import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export function timeOf(value: JsonValue | undefined) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const time = new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

export function addressOf(value: JsonValue | undefined) {
  const url = stringOf(value);
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

// Each git provider prefixes its own keys, such as githubCommitRef or gitlabCommitRef.
export function metaOf(meta: JsonValue | undefined, suffix: string) {
  if (!isRecord(meta)) return null;
  for (const [key, value] of Object.entries(meta)) {
    if (key.endsWith(suffix) && typeof value === "string" && value) return value;
  }
  return null;
}

export function deploymentIdOf(value: JsonValue | undefined) {
  return isRecord(value) ? (stringOf(value.id) ?? stringOf(value.uid)) : null;
}

// The list and the single lookup name the same fields differently, such as uid and id or
// state and readyState, so both are brought to one form.
export function deploymentShapeOf(value: JsonValue): JsonValue {
  if (!isRecord(value)) return value;
  const creator = isRecord(value.creator) ? value.creator : null;
  const aliases = Array.isArray(value.alias) ? value.alias.map(addressOf) : [];
  return {
    id: deploymentIdOf(value),
    name: stringOf(value.name),
    url: addressOf(value.url),
    state: stringOf(value.readyState) ?? stringOf(value.state),
    target: stringOf(value.target) ?? "preview",
    projectId: stringOf(value.projectId),
    inspectorUrl: stringOf(value.inspectorUrl),
    branch: metaOf(value.meta, "CommitRef"),
    commitSha: metaOf(value.meta, "CommitSha"),
    commitMessage: metaOf(value.meta, "CommitMessage"),
    creator: stringOf(creator?.username),
    createdAt: timeOf(value.createdAt ?? value.created),
    readyAt: timeOf(value.ready),
    errorMessage: stringOf(value.errorMessage),
    aliases: aliases.filter((alias) => alias !== null),
    meta: isRecord(value.meta) ? value.meta : {},
  };
}

function repositoryOf(link: JsonRecord | null) {
  if (!link) return null;
  const owner = stringOf(link.org) ?? stringOf(link.owner) ?? stringOf(link.projectNamespace);
  const name = stringOf(link.repo) ?? stringOf(link.slug) ?? stringOf(link.projectName);
  return owner && name ? `${owner}/${name}` : name;
}

export function projectShapeOf(value: JsonValue): JsonValue {
  if (!isRecord(value)) return value;
  const link = isRecord(value.link) ? value.link : null;
  return {
    id: stringOf(value.id),
    name: stringOf(value.name),
    framework: stringOf(value.framework),
    nodeVersion: stringOf(value.nodeVersion),
    gitProvider: stringOf(link?.type),
    repository: repositoryOf(link),
    productionBranch: stringOf(link?.productionBranch),
    createdAt: timeOf(value.createdAt),
    updatedAt: timeOf(value.updatedAt),
  };
}
