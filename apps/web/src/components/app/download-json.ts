import { fileSchemaUrlOf } from "~/lib/templates/json-schema";
import type { FileSchemaKind } from "~/lib/templates/json-schema";

export function downloadNameOf(name: string, fallback: string, extension = ".json") {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || fallback}${extension}`;
}

export function withFileSchema<T extends object>(kind: FileSchemaKind, data: T) {
  return { $schema: fileSchemaUrlOf(kind), ...data };
}

export function downloadJson(fileName: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
