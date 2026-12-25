import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

export const channelTypeChoices = ["all", "public", "private", "dm"] as const;

export const sortDirections = ["desc", "asc"] as const;

export const searchSortModes = ["score", "timestamp"] as const;

const maxEmojiLength = 200;

const tsPattern = /^\d+(?:\.\d+)?$/;
const permalinkTsPattern =
  /slack\.com\/archives\/([CDG][A-Z0-9]{8,})\/p(\d{10})(\d{6})(?:\?([^#\s]*))?/i;
const idPattern = /^[A-Za-z0-9_-]+$/;
const channelNamePattern = /^[a-z0-9_-]{1,80}$/;
const isoDayPattern = /^\d{4}-\d{2}-\d{2}$/;
const zonedPattern =
  /(?:GMT|UTC|\b[ECMP][SD]T)\b|\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[AP]M\s*)?(?:Z|[+-]\d{1,2}(?::?\d{2})?)$/i;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function requiredText(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function optionalText(value: JsonValue) {
  const text = textOf(value).trim();
  return text || undefined;
}

export function messageTsOf(value: JsonValue, label = "message timestamp") {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter a ${label}.`);
  const permalink = permalinkTsPattern.exec(text);
  if (permalink?.[2] && permalink[3]) {
    return `${permalink[2]}.${permalink[3]}`;
  }
  if (!tsPattern.test(text)) {
    throw new Error(
      `${text} is not a Slack ${label}. Use a timestamp such as 1700000000.123456 or a Slack message link.`,
    );
  }
  return text;
}

export function threadTsOf(value: JsonValue, label = "thread timestamp") {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter a ${label}.`);
  const permalink = permalinkTsPattern.exec(text);
  if (permalink) {
    const query = permalink[4] ?? "";
    const queryTs = new URLSearchParams(query).get("thread_ts");
    if (queryTs && tsPattern.test(queryTs)) return queryTs;
    if (permalink[2] && permalink[3]) return `${permalink[2]}.${permalink[3]}`;
  }
  if (!tsPattern.test(text)) {
    throw new Error(
      `${text} is not a Slack ${label}. Use a timestamp such as 1700000000.123456 or a Slack message link.`,
    );
  }
  return text;
}

export function optionalThreadTsOf(value: JsonValue) {
  return isBlank(value) ? undefined : threadTsOf(value, "thread timestamp");
}

export function channelFromLinkOrInput(value: JsonValue) {
  const text = textOf(value).trim();
  const permalink = permalinkTsPattern.exec(text);
  return permalink?.[1] ?? "";
}

function withoutColons(text: string) {
  if (text.length > maxEmojiLength) {
    throw new Error(`Emoji names have at most ${maxEmojiLength} characters.`);
  }
  return text.replace(/^:+|:+$/g, "");
}

export function emojiNameOf(value: JsonValue) {
  const name = withoutColons(textOf(value).trim());
  if (!name) throw new Error("Enter an emoji name, such as thumbsup.");
  if (/\s/.test(name)) throw new Error("Emoji names cannot contain spaces.");
  return name;
}

export function statusEmojiOf(value: JsonValue) {
  const raw = textOf(value).trim();
  if (!raw) return "";
  const cleaned = withoutColons(raw);
  if (!cleaned) return "";
  return `:${cleaned}:`;
}

export function slackIdOf(value: JsonValue, label: string) {
  const id = textOf(value).trim();
  if (!id) throw new Error(`Enter ${label}.`);
  if (!idPattern.test(id)) throw new Error(`${id} is not a valid ${label}.`);
  return id;
}

export function newChannelNameOf(value: JsonValue) {
  const name = textOf(value).trim().replace(/^#/, "").toLowerCase();
  if (!name) throw new Error("Enter a channel name.");
  if (!channelNamePattern.test(name)) {
    throw new Error(
      "Channel names may only contain lowercase letters, numbers, hyphens, and underscores (up to 80 characters).",
    );
  }
  return name;
}

export function jsonListOf(value: JsonValue, label: string): JsonRecord[] | undefined {
  if (isBlank(value)) return undefined;
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value.trim()) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
    }
  }
  if (!Array.isArray(parsed) || !parsed.every(isRecord)) {
    throw new Error(`${label} must be a JSON list of objects.`);
  }
  return parsed;
}

export function jsonObjectOf(value: JsonValue, label: string): JsonRecord {
  let parsed = value;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) throw new Error(`Enter ${label}.`);
    try {
      parsed = JSON.parse(text) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
    }
  }
  if (!isRecord(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed;
}

export function listInputOf(value: JsonValue) {
  if (Array.isArray(value)) {
    return value.map((item) => textOf(item).trim()).filter(Boolean);
  }
  return textOf(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function wholeNumberOf(
  value: JsonValue,
  label: string,
  bounds: { min: number; max: number; fallback?: number },
) {
  const text = textOf(value).trim();
  if (!text && bounds.fallback !== undefined) return bounds.fallback;
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < bounds.min || parsed > bounds.max) {
    throw new Error(`${label} must be a whole number from ${bounds.min} to ${bounds.max}.`);
  }
  return parsed;
}

// A date without a zone is read as UTC, so the result does not depend on where the server runs.
export function utcMillisOf(text: string) {
  const time = Date.parse(text);
  if (Number.isNaN(time) || isoDayPattern.test(text) || zonedPattern.test(text)) return time;
  return time - new Date(time).getTimezoneOffset() * 60_000;
}

export function unixSecondsOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const num = Number(text);
    if (num >= 1e12) {
      throw new Error(`${label} looks like milliseconds. Pass Unix seconds instead.`);
    }
    return Math.floor(num);
  }
  const ms = utcMillisOf(text);
  if (Number.isNaN(ms)) {
    throw new Error(
      `${label} must be a Unix timestamp in seconds or an ISO date/time with timezone such as 2026-01-15T09:30:00Z.`,
    );
  }
  return Math.floor(ms / 1000);
}

export function optionalUnixSecondsOf(value: JsonValue, label: string) {
  return isBlank(value) ? undefined : unixSecondsOf(value, label);
}

export function slackHistoryTsOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) return undefined;
  if (tsPattern.test(text)) return text;
  const ms = utcMillisOf(text);
  if (Number.isNaN(ms)) {
    throw new Error(
      `${label} must be a Slack timestamp or an ISO date/time with timezone such as 2026-01-15T09:30:00Z.`,
    );
  }
  return (ms / 1000).toFixed(6);
}
