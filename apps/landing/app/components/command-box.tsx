import { Island } from "@hamur/adapter-react";

import Copy from "#app/islands/html/copy";

import { CopyButton } from "./copy-button.tsx";

export function CommandBox({ command }: { command: string }) {
  return (
    <div className="bg-raised shadow-control flex h-9 min-w-0 items-center gap-2 rounded-md pr-1 pl-3">
      <code className="text-ink min-w-0 flex-1 truncate font-mono text-[12.5px]/5">{command}</code>
      <CopyButton text={command} label="Copy command" />
      <Island component={Copy} on="idle" />
    </div>
  );
}
