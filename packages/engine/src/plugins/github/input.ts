import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { apiBase, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const listStates = ["open", "closed", "all"] as const;

export const listOrders = ["newest", "oldest", "updated"] as const;

export const listOrderParams: Record<(typeof listOrders)[number], Record<string, string>> = {
  newest: { sort: "created", direction: "desc" },
  oldest: { sort: "created", direction: "asc" },
  updated: { sort: "updated", direction: "desc" },
};

export const issueStates = ["keep", "open", "completed", "not_planned"] as const;

export const pullStates = ["keep", "open", "closed"] as const;

export const mergeMethods = ["merge", "squash", "rebase"] as const;

export const reviewEvents = ["APPROVE", "REQUEST_CHANGES", "COMMENT"] as const;

export const choices = ["no", "yes"] as const;

export const runStatuses = [
  "any",
  "queued",
  "in_progress",
  "completed",
  "success",
  "failure",
  "cancelled",
] as const;

const repositoryPattern = /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/;

const digitsPattern = /^\d+$/;

const maxFileBytes = 1024 * 1024;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalText(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requiredText(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function repositoryOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a repository")
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "")
    .replace(/^\/+/, "");
  const name = text
    .split("/")
    .slice(0, 2)
    .join("/")
    .replace(/\.git$/i, "");
  if (!repositoryPattern.test(name)) {
    throw new Error(
      `${text} is not a repository. Enter the owner and the name, such as octocat/hello-world.`,
    );
  }
  return name;
}

export function repositoryUrl(config: { repository: JsonValue }, path = "") {
  const [owner = "", name = ""] = repositoryOf(config.repository).split("/");
  return `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${path}`;
}

export function numberOf(value: JsonValue | undefined, label: string) {
  const text = requiredText(value, label).replace(/^#/, "");
  const number = Number(text);
  if (!digitsPattern.test(text) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${text} is not a number. Enter ${label}, such as 42.`);
  }
  return number;
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function namesOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value) ? value.map(textOf) : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim().replace(/^@/, "")).filter(Boolean))];
}

export function timeOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(
      `${label} is not a date. Use a format like 2026-12-31 or 2026-12-31T00:00:00Z.`,
    );
  }
  return new Date(time).toISOString();
}

export function filePathOf(value: JsonValue | undefined) {
  const parts = requiredText(value, "a file path")
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part === "." || part === "..")) {
    throw new Error("Enter the path of a file in the repository, such as docs/readme.md.");
  }
  return parts.map(encodeURIComponent).join("/");
}

export function withoutEmpty(fields: Record<string, JsonValue | null>): JsonRecord {
  const kept: JsonRecord = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) kept[name] = value;
  }
  return kept;
}

export function queryOf(fields: Record<string, string | null>) {
  const query: Record<string, string> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) query[name] = value;
  }
  return query;
}

export function encodeFile(content: string) {
  const bytes = new TextEncoder().encode(content);
  if (bytes.length > maxFileBytes) {
    throw new Error("The file content is larger than 1 MB, which is the most this node writes.");
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function decodeFile(content: string) {
  const binary = atob(content.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
