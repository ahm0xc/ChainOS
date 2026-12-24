import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";

import type { TemplateRequirementNotes } from "./sanitize";

export type TemplateLeak = {
  nodeId: string;
  nodeKey: string;
  path: string;
  kind: "secret-value" | "token-pattern";
  message: string;
};

export type TemplateTextFields = {
  name?: string;
  summary?: string;
  description?: string;
  creatorName?: string;
  requirementNotes?: TemplateRequirementNotes;
};

const expressionPattern = /\{\{[\s\S]*?\}\}/g;
const bearerPattern = /\bBearer\s+([^\s{{][^\s]*)/i;
const basicPattern = /\bBasic\s+([^\s{{][^\s]*)/i;
const prefixPattern =
  /(?:^|[^A-Za-z0-9_])((?:sk_live_|sk_test_|sk-|pk_live_|rk_live_|whsec_|ghp_|gho_|ghs_|github_pat_|glpat-|xoxb-|xoxp-|xoxa-|xapp-|SG\.|ya29\.|AKIA|AIza)[A-Za-z0-9_\-./+=]{8,})/;
const jwtPattern = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/;
const pemPattern = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const credentialUrlPattern = /https?:\/\/[^/\s]+:[^/\s]+@/i;
const querySecretPattern =
  /[?&](?:access_token|api_key|apikey|auth|signature|sig|password|token|key|secret)=([^&\s]+)/i;
const namedSecretPattern =
  /(?:^|[^A-Za-z0-9_])(?:authorization|api[-_]?key|token|secret|password)\s*[:=]\s*["']?([^\s"',}]{16,})/i;
const urlPattern = /https?:\/\/[^\s"'<>\\]+/gi;
const triggerPathPattern = /^\/(?:api\/hooks(?:\/test)?|f(?:\/test)?)\/[^/]+\/?$/;

function withoutExpressions(text: string) {
  return text.replace(expressionPattern, " ");
}

function isExpressionValue(text: string) {
  return /^\s*\{\{[\s\S]*\}\}\s*$/.test(text);
}

function isSensitiveKey(key: string) {
  const lower = key.toLowerCase().replace(/\s+/g, "");
  return (
    lower.includes("auth") ||
    lower.includes("api-key") ||
    lower.includes("apikey") ||
    lower.includes("api_key") ||
    lower.includes("token") ||
    lower.includes("secret") ||
    lower.includes("password") ||
    lower.includes("credential") ||
    lower.includes("cookie") ||
    lower.includes("session")
  );
}

function walk(
  value: JsonValue,
  path: string,
  visit: (text: string, path: string, key: string | null) => void,
  key: string | null = null,
) {
  if (typeof value === "string") {
    visit(value, path, key);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${path}[${index}]`, visit, key));
    return;
  }
  if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      walk(inner, path ? `${path}.${name}` : name, visit, name);
    }
  }
}

function walkObjects(
  value: JsonValue,
  path: string,
  visit: (value: JsonValue, path: string) => void,
) {
  visit(value, path);
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkObjects(item, `${path}[${index}]`, visit));
    return;
  }
  if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      walkObjects(inner, path ? `${path}.${name}` : name, visit);
    }
  }
}

function triggerUrlHit(text: string) {
  const literal = withoutExpressions(text);
  for (const match of literal.matchAll(urlPattern)) {
    const raw = match[0]!.replace(/[),.;]+$/, "");
    try {
      if (triggerPathPattern.test(new URL(raw).pathname)) return true;
    } catch {
      continue;
    }
  }
  return false;
}

function tokenPatternHit(text: string, key: string | null) {
  const literal = withoutExpressions(text);
  if (bearerPattern.test(literal) || basicPattern.test(literal)) return true;
  if (prefixPattern.test(literal)) return true;
  if (jwtPattern.test(literal) || pemPattern.test(literal)) return true;
  if (credentialUrlPattern.test(literal)) return true;
  const query = querySecretPattern.exec(literal);
  if (query && query[1] && !query[1].includes("{{") && query[1]!.length >= 8) return true;
  if (namedSecretPattern.test(literal)) return true;
  if (
    key &&
    isSensitiveKey(key) &&
    !isExpressionValue(text) &&
    withoutExpressions(text).trim().length >= 12
  ) {
    return true;
  }
  return false;
}

function headerPairHit(value: JsonValue) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const key = value.key;
  const inner = value.value;
  if (typeof key !== "string" || typeof inner !== "string") return false;
  if (!isSensitiveKey(key)) return false;
  if (isExpressionValue(inner)) return false;
  return withoutExpressions(inner).trim().length >= 12;
}

function credentialMessage(label: string) {
  return `${label} may contain a pasted credential.`;
}

function triggerMessage(label: string) {
  return `${label} contains a webhook or form URL. Anyone with the template could trigger that workflow.`;
}

function scanText(
  text: string,
  path: string,
  key: string | null,
  label: string,
  secrets: string[],
  leaks: TemplateLeak[],
  nodeId: string,
) {
  for (const secret of secrets) {
    if (!text.includes(secret)) continue;
    leaks.push({
      nodeId,
      nodeKey: label,
      path,
      kind: "secret-value",
      message: `${label} still contains a secret value.`,
    });
    break;
  }
  if (triggerUrlHit(text)) {
    leaks.push({
      nodeId,
      nodeKey: label,
      path,
      kind: "token-pattern",
      message: triggerMessage(label),
    });
  }
  if (!tokenPatternHit(text, key)) return;
  leaks.push({
    nodeId,
    nodeKey: label,
    path,
    kind: "token-pattern",
    message: credentialMessage(label),
  });
}

export function findLeaks(graph: WorkflowGraph, knownSecretValues: string[]) {
  const secrets = [...new Set(knownSecretValues)].filter((value) => value.length >= 8);
  const leaks: TemplateLeak[] = [];

  for (const node of graph.nodes) {
    walk(node.config, "config", (text, path, key) => {
      scanText(text, path, key, node.key, secrets, leaks, node.id);
    });
    walkObjects(node.config, "config", (value, path) => {
      if (!headerPairHit(value)) return;
      leaks.push({
        nodeId: node.id,
        nodeKey: node.key,
        path,
        kind: "token-pattern",
        message: credentialMessage(node.key),
      });
    });
  }

  for (const annotation of graph.annotations ?? []) {
    const [text, field, label] =
      annotation.kind === "note"
        ? [annotation.text, "text", "A sticky note"]
        : annotation.kind === "video"
          ? [annotation.url, "url", "A video link"]
          : [annotation.title, "title", "A section title"];
    scanText(text, field, null, label, secrets, leaks, annotation.id);
  }

  return leaks;
}

export function findTextLeaks(fields: TemplateTextFields, knownSecretValues: string[]) {
  const secrets = [...new Set(knownSecretValues)].filter((value) => value.length >= 8);
  const leaks: TemplateLeak[] = [];
  const entries: { key: string; value: string }[] = [];
  if (fields.name) entries.push({ key: "name", value: fields.name });
  if (fields.summary) entries.push({ key: "summary", value: fields.summary });
  if (fields.description) entries.push({ key: "description", value: fields.description });
  if (fields.creatorName) entries.push({ key: "creatorName", value: fields.creatorName });
  for (const [slot, note] of Object.entries(fields.requirementNotes?.plugins ?? {})) {
    if (note) entries.push({ key: `plugin note ${slot}`, value: note });
  }
  for (const [name, note] of Object.entries(fields.requirementNotes?.secrets ?? {})) {
    if (note) entries.push({ key: `secret note ${name}`, value: note });
  }
  for (const entry of entries) {
    scanText(entry.value, entry.key, null, entry.key, secrets, leaks, entry.key);
  }
  return leaks;
}
