import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export function rows(value: JsonValue | undefined) {
  return listOf(value).map((item) => (isRecord(item) ? item : {}));
}

export function strings(value: JsonValue | undefined) {
  return listOf(value).filter((item) => typeof item === "string");
}

export function searchResultOf(item: JsonRecord, summary: JsonValue = stringOf(item.summary)) {
  return {
    title: stringOf(item.title),
    url: stringOf(item.url) ?? "",
    id: stringOf(item.id),
    publishedDate: stringOf(item.publishedDate),
    author: stringOf(item.author),
    image: stringOf(item.image),
    favicon: stringOf(item.favicon),
    text: stringOf(item.text),
    highlights: strings(item.highlights),
    summary,
  };
}

export function groundingOf(value: JsonValue | undefined) {
  return rows(value).map((item) => ({
    field: stringOf(item.field) ?? "",
    citations: rows(item.citations).map((citation) => ({
      url: stringOf(citation.url) ?? "",
      title: stringOf(citation.title),
    })),
    confidence: stringOf(item.confidence),
  }));
}
