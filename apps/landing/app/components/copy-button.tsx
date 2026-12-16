import { CheckIcon } from "@solar-icons/react/outline/check";
import { CopyIcon } from "@solar-icons/react/outline/copy";

export function CopyButton({ text, label }: { text: string; label: string }) {
  return (
    <button
      type="button"
      data-copy={text}
      data-state="pending"
      aria-label={label}
      className="text-muted hover:text-ink grid size-7 shrink-0 place-items-center rounded transition-[color,transform] duration-150 ease-out active:scale-[0.92]"
    >
      <span className="swap">
        <CopyIcon size={14} data-when="pending" />
        <CheckIcon size={14} data-when="done" className="text-ok" />
      </span>
    </button>
  );
}
