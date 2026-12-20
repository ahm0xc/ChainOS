import { CheckIcon } from "@solar-icons/react/outline/check";
import { CopyIcon } from "@solar-icons/react/outline/copy";
import { useRef } from "react";

export default function CopyButton({ text, label }: { text: string; label: string }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | undefined>(undefined);

  async function copy() {
    await navigator.clipboard.writeText(text);
    buttonRef.current?.setAttribute("data-state", "done");
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(
      () => buttonRef.current?.setAttribute("data-state", "pending"),
      1600,
    );
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={copy}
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
