import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { useRef } from "react";

export function CommandBox({
  command,
  label,
  icon,
}: {
  command: string;
  label?: string;
  icon?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | undefined>(undefined);

  async function copy() {
    await navigator.clipboard.writeText(command);
    buttonRef.current?.setAttribute("data-copied", "");
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(
      () => buttonRef.current?.removeAttribute("data-copied"),
      1600,
    );
  }

  return (
    <div className="bg-raised flex h-9 min-w-0 items-center gap-2 rounded-md pr-1 pl-3 shadow-[inset_0_0_0_0.5px_var(--color-line),0_1px_2px_rgb(0_0_0/0.4)]">
      {icon ? <img src={icon} width={16} height={16} alt="" className="size-4 shrink-0" /> : null}
      {label ? <span className="text-muted shrink-0 text-[13px]/5">{label}</span> : null}
      <code className="text-ink min-w-0 flex-1 truncate font-mono text-[12.5px]/5">{command}</code>
      <button
        ref={buttonRef}
        type="button"
        onClick={copy}
        aria-label={`Copy ${label ?? "command"}`}
        className="group text-muted hover:text-ink grid size-7 shrink-0 place-items-center rounded transition-colors"
      >
        <CopyIcon size={14} className="group-data-copied:hidden" />
        <CheckIcon size={14} className="hidden group-data-copied:block" />
      </button>
    </div>
  );
}
