import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const blockTypes = new Set([
  "paragraph",
  "heading",
  "codeBlock",
  "blockquote",
  "bulletList",
  "orderedList",
  "taskList",
  "listItem",
  "taskItem",
  "panel",
  "rule",
  "table",
  "tableRow",
  "tableHeader",
  "tableCell",
  "mediaSingle",
  "mediaGroup",
  "expand",
  "nestedExpand",
]);

const labelledTypes = new Set(["mention", "emoji", "status", "date"]);

const cardTypes = new Set(["inlineCard", "blockCard", "embedCard"]);

function typeOf(node: JsonValue) {
  return isRecord(node) ? stringOf(node.type) : null;
}

function textOfNode(node: JsonValue): string {
  if (!isRecord(node)) return "";
  const type = stringOf(node.type) ?? "";
  const attrs = recordOf(node.attrs);
  if (type === "text") return stringOf(node.text) ?? "";
  if (type === "hardBreak") return "\n";
  if (labelledTypes.has(type)) {
    return stringOf(attrs?.text) ?? stringOf(attrs?.shortName) ?? stringOf(attrs?.timestamp) ?? "";
  }
  if (cardTypes.has(type)) return stringOf(attrs?.url) ?? "";
  const children = listOf(node.content);
  const hasBlocks = children.some((child) => blockTypes.has(typeOf(child) ?? ""));
  const separator = type === "doc" ? "\n\n" : hasBlocks ? "\n" : "";
  const text = children
    .map(textOfNode)
    .filter((part) => part !== "" || !hasBlocks)
    .join(separator);
  return type === "listItem" || type === "taskItem" ? `- ${text}` : text;
}

// The REST API sends rich text as an Atlassian Document and webhooks send it as plain text.
export function plainTextOf(value: JsonValue | undefined) {
  if (typeof value === "string") return value;
  return isRecord(value) ? textOfNode(value) : null;
}

function isDocument(value: JsonValue | undefined): value is JsonRecord {
  return isRecord(value) && value.type === "doc" && Array.isArray(value.content);
}

function writtenDocumentOf(text: string) {
  if (!text.trimStart().startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text) as JsonValue;
    return isDocument(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function paragraphOf(text: string): JsonRecord {
  const content: JsonValue[] = [];
  for (const line of text.split("\n")) {
    if (content.length > 0) content.push({ type: "hardBreak" });
    if (line) content.push({ type: "text", text: line });
  }
  return { type: "paragraph", content };
}

// Text becomes one paragraph per block of lines. An Atlassian Document is sent as it is.
export function documentOf(value: JsonValue | undefined): JsonRecord {
  if (isDocument(value)) return value;
  const text = typeof value === "string" ? value : value == null ? "" : JSON.stringify(value);
  const written = writtenDocumentOf(text);
  if (written) return written;
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((part) => part.replace(/^\n+|\n+$/g, ""))
    .filter((part) => part.trim() !== "");
  return { type: "doc", version: 1, content: paragraphs.map(paragraphOf) };
}
