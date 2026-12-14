import type { ProseProps } from "@hamur/content/html";

export function codeBlock({ html }: ProseProps) {
  return typeof html === "string" ? html : "";
}
