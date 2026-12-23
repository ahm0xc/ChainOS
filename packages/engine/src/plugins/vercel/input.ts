import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { maxListResults } from "./api.ts";

export const deploymentStates = [
  "any",
  "READY",
  "ERROR",
  "BUILDING",
  "QUEUED",
  "CANCELED",
] as const;

export const targets = ["any", "production", "preview"] as const;

export const choices = ["no", "yes"] as const;

const deploymentIdPrefix = "dpl_";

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

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function queryOf(fields: Record<string, string | null>) {
  const query: Record<string, string> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value !== null) query[name] = value;
  }
  return query;
}

export function projectOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text) return null;
  const parts = text
    .replace(/^(?:https?:\/\/)?vercel\.com\//i, "")
    .split(/[/?#]/)
    .filter(Boolean);
  return (/^https?:\/\/|^vercel\.com\//i.test(text) ? parts[1] : parts[0]) ?? null;
}

export function requiredProject(value: JsonValue | undefined) {
  const project = projectOf(value);
  if (!project) throw new Error("Enter a project name or ID.");
  return project;
}

// A deployment is named by its ID or by its address, and Vercel looks both up in one place.
export function deploymentOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a deployment ID or URL")
    .replace(/^https?:\/\//i, "")
    .replace(/[/?#].*$/, "");
  if (!text) throw new Error("Enter a deployment ID or URL.");
  return text;
}

export function isDeploymentId(reference: string) {
  return reference.startsWith(deploymentIdPrefix);
}
