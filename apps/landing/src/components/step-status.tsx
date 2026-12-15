import { CheckCircleIcon as CheckCircleBoldIcon } from "@solar-icons/react/bold/check-circle";
import { LoaderIcon } from "@solar-icons/react/outline/loader";

export function StepStatus() {
  return (
    <span className="swap shrink-0">
      <span data-when="pending" className="border-faint size-3 rounded-full border-[1.5px]" />
      <span data-when="running">
        <LoaderIcon size={15} className="text-code animate-spin" />
      </span>
      <CheckCircleBoldIcon data-when="done" size={16} className="text-ok" />
    </span>
  );
}
