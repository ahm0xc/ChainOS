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

export function TrashWorkflowDialog({
  workflow,
  onOpenChange,
  onConfirm,
}: {
  workflow: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={workflow !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        {workflow && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>Move {workflow.name} to the trash?</AlertDialogTitle>
              <AlertDialogDescription>
                Its webhooks stop answering. You can restore the workflow from the trash.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onConfirm}>
                Move to trash
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
