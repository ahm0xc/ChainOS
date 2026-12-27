import { useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { notifyError } from "~/components/app/notify";
import { Badge } from "~/components/ui/badge";
import { Switch } from "~/components/ui/switch";
import { invalidatePage } from "~/lib/router/invalidate";
import { setWorkflowActive } from "~/lib/workflows/functions";

export function WorkflowStateToggle({
  workflow,
}: {
  workflow: {
    id: string;
    name: string;
    isActive: boolean;
    isPublished: boolean;
    hasUnpublishedChanges: boolean;
  };
}) {
  const router = useRouter();
  const [pending, setPending] = useState<boolean | null>(null);
  const checked = pending ?? workflow.isActive;

  async function change(next: boolean) {
    setPending(next);
    try {
      await setWorkflowActive({ data: { workflowId: workflow.id, isActive: next } });
      await invalidatePage(router);
    } catch (error) {
      notifyError(next ? "Couldn’t turn the workflow on" : "Couldn’t turn the workflow off", error);
    }
    setPending(null);
  }

  const isDraft = !workflow.isPublished || workflow.hasUnpublishedChanges;
  const canToggle = workflow.isPublished || workflow.isActive;

  return (
    <span className="flex items-center gap-2">
      <Switch
        size="sm"
        checked={checked}
        disabled={!canToggle}
        onCheckedChange={change}
        aria-label={`Turn ${workflow.name} ${checked ? "off" : "on"}`}
      />
      {isDraft && <Badge variant="outline">Draft</Badge>}
    </span>
  );
}
