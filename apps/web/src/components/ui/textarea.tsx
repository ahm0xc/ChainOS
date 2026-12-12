import { cn } from "cn";
import * as React from "react";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full resize-none rounded-[7px] px-2.5 py-2 text-base/5 tracking-[-0.005em] md:text-[13px]/5 border-[0.5px] border-edge-field bg-surface-field text-fg-primary shadow-field transition-[border-color,box-shadow] outline-none placeholder:text-fg-faint hover:border-edge-checkbox focus-visible:border-edge-checkbox-hover focus-visible:ring-[3px] focus-visible:ring-ring/15 read-only:bg-surface-field-readonly disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/15",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
