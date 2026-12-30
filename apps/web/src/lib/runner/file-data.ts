import type { JsonValue } from "@repo/engine/graph";
import { isFileValue, isInlineFile } from "@repo/engine/plugins";

export function withoutFileData(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(withoutFileData);
  if (typeof value !== "object" || value === null) return value;
  if (isFileValue(value)) {
    return isInlineFile(value)
      ? { ...value, base64: `[${value.size} bytes of file data are not recorded]` }
      : value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, withoutFileData(inner)]),
  );
}

export function hasInlineFile(value: JsonValue): boolean {
  if (Array.isArray(value)) return value.some(hasInlineFile);
  if (typeof value !== "object" || value === null) return false;
  if (isFileValue(value)) return isInlineFile(value);
  return Object.values(value).some(hasInlineFile);
}

// A file kept in memory lives in the trigger payload while its run is going. Once the run is over
// only its name, type and size stay, and reading it says that the content is gone.
export function withExpiredFiles(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(withExpiredFiles);
  if (typeof value !== "object" || value === null) return value;
  if (isFileValue(value)) {
    return isInlineFile(value)
      ? { name: value.name, mimeType: value.mimeType, size: value.size, id: "expired" }
      : value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, withExpiredFiles(inner)]),
  );
}
