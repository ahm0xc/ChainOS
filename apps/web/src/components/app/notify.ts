import { toast } from "~/components/ui/toast";

export function messageOf(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong on our side. Try again in a moment.";
}

export function notifyError(title: string, error: unknown) {
  toast.add({ type: "error", title, description: messageOf(error) });
}

export function notifySuccess(
  title: string,
  description?: string,
  action?: { label: string; onClick: () => void },
) {
  toast.add({
    type: "success",
    title,
    description,
    actionProps: action ? { children: action.label, onClick: action.onClick } : undefined,
  });
}
