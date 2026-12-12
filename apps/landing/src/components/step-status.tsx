import { CheckCircleIcon, CircleNotchIcon } from "@phosphor-icons/react";

export function StepStatus() {
  return (
    <span className="swap shrink-0">
      <span data-when="pending" className="border-faint size-3 rounded-full border-[1.5px]" />
      <span data-when="running">
        <CircleNotchIcon size={15} weight="bold" className="text-code animate-spin" />
      </span>
      <CheckCircleIcon data-when="done" size={16} weight="fill" className="text-ok" />
    </span>
  );
}
