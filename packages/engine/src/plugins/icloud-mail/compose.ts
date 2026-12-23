import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { isFileValue, megabytesOf } from "../files.ts";
import type { MessageFormat } from "../gmail/mime.ts";
import type { OutgoingAttachment } from "./mime-build.ts";

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function bodyOf(body: JsonValue, format: MessageFormat) {
  const content = textOf(body);
  return format === "html" ? { html: content, text: null } : { text: content, html: null };
}

export function replySubjectOf(subject: string) {
  const line = subject.replace(/[\r\n]+/g, " ").trim();
  return /^re:/i.test(line) ? line : `Re: ${line}`;
}

function filesIn(value: JsonValue) {
  if (isBlank(value)) return [];
  const list = Array.isArray(value) ? value.filter((item) => !isBlank(item)) : [value];
  return list.map((item) => {
    if (!isFileValue(item)) {
      throw new Error(
        "Attachments must be files from other nodes, such as a Drive download. Pass one file or a list of files.",
      );
    }
    return item;
  });
}

export async function attachmentsOf(
  value: JsonValue,
  files: PluginFiles,
  limits: EngineLimits,
): Promise<OutgoingAttachment[]> {
  const found = filesIn(value);
  const attachments: OutgoingAttachment[] = [];
  for (const file of found) {
    if (file.size > limits.maxFileBytes) {
      throw new Error(
        `${file.name || "An attachment"} is larger than ${megabytesOf(limits.maxFileBytes)} MB, which is the largest file a node can use.`,
      );
    }
    attachments.push({
      filename: file.name || "attachment",
      mimeType: file.mimeType || "application/octet-stream",
      bytes: await files.bytes(file, limits.maxFileBytes),
    });
  }
  return attachments;
}
