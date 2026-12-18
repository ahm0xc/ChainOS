import { cn } from "cn";
import type { ComponentProps } from "react";

function ScribbleNote({ className, children, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="scribble-note"
      className={cn(
        "text-brand-strong pointer-events-none inline-flex items-end gap-0.5 select-none",
        className,
      )}
      {...props}
    >
      <svg
        viewBox="0 0 44 30"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="mb-1 h-[30px] w-11 shrink-0"
      >
        <path d="M42 24C34 27 22 26 14 19C10 15.5 8.5 12.5 8 10.5" />
        <path d="M8 10.5L8.6 19" />
        <path d="M8 10.5L16.5 14.2" />
      </svg>
      <span className="-rotate-3 text-[13px]/5 font-medium tracking-[-0.005em] whitespace-nowrap italic">
        {children}
      </span>
    </span>
  );
}

export { ScribbleNote };
