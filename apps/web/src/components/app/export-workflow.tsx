import { useEffect, useRef, useState } from "react";

import { downloadJson, downloadNameOf, withFileSchema } from "~/components/app/download-json";
import { messageOf, notifyError } from "~/components/app/notify";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Spinner } from "~/components/ui/spinner";
import { exportWorkflowFile } from "~/lib/templates/functions";

type ExportTarget = { id: string; name: string };

type ExportWarning = { workflow: ExportTarget; message: string };

export function useWorkflowExport({ prepare }: { prepare?: () => Promise<boolean> } = {}) {
  const [warning, setWarning] = useState<ExportWarning | null>(null);
  const [pending, setPending] = useState(false);
  const prepareRef = useRef(prepare);

  useEffect(() => {
    prepareRef.current = prepare;
  });

  async function exportWorkflow(workflow: ExportTarget, acknowledgeWarnings = false) {
    setPending(true);
    try {
      if (prepareRef.current && !(await prepareRef.current())) {
        setWarning(null);
        notifyError(
          "Couldn’t export the workflow",
          new Error("Your latest changes are not saved yet. Save them, then export again."),
        );
        return;
      }
      const payload = await exportWorkflowFile({
        data: { workflowId: workflow.id, ...(acknowledgeWarnings ? { acknowledgeWarnings } : {}) },
      });
      downloadJson(
        downloadNameOf(payload.name || workflow.name, "workflow"),
        withFileSchema("workflow", payload),
      );
      setWarning(null);
    } catch (error) {
      const message = messageOf(error);
      if (!acknowledgeWarnings && message.includes("confirm you want to continue")) {
        setWarning({ workflow, message });
        return;
      }
      setWarning(null);
      notifyError("Couldn’t export the workflow", error);
    } finally {
      setPending(false);
    }
  }

  const dialog = (
    <AlertDialog
      open={warning !== null}
      onOpenChange={(open) => {
        if (!open) setWarning(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Check this workflow before you export it</AlertDialogTitle>
          <AlertDialogDescription>
            {warning?.message} Anyone you give the file to can read it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={() => warning && void exportWorkflow(warning.workflow, true)}
          >
            {pending ? <Spinner className="text-current" /> : null}
            Export anyway
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { exportWorkflow, dialog };
}
