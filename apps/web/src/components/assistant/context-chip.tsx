import { FolderIcon } from "@solar-icons/react/bold/folder";
import { PlayIcon } from "@solar-icons/react/bold/play";
import { Widget2Icon } from "@solar-icons/react/bold/widget-2";
import { WorkflowIcon } from "@solar-icons/react/bold/workflow";
import type { Icon } from "@solar-icons/react/lib/types";
import { CloseIcon } from "@solar-icons/react/outline/close";

import { Badge } from "~/components/ui/badge";
import type { ContextItem } from "~/lib/assistant/types";

const icons: Record<ContextItem["kind"], Icon> = {
  project: FolderIcon,
  workflow: WorkflowIcon,
  run: PlayIcon,
  template: Widget2Icon,
};

const kinds: Record<ContextItem["kind"], string> = {
  project: "project",
  workflow: "workflow",
  run: "run",
  template: "template",
};

export function ContextChip({ item, onRemove }: { item: ContextItem; onRemove?: () => void }) {
  const KindIcon = icons[item.kind];

  return (
    <Badge variant="secondary" className="max-w-44 gap-1">
      <KindIcon className="text-fg-tertiary size-3 shrink-0" />
      <span className="truncate">{item.label}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove the ${kinds[item.kind]} ${item.label} from this message`}
          className="text-fg-muted hover:text-fg-primary focus-visible:outline-ring -mr-0.5 flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-colors duration-150 focus-visible:outline-2"
          onClick={onRemove}
        >
          <CloseIcon className="size-2.5" />
        </button>
      ) : null}
    </Badge>
  );
}
