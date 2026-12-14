import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";
import * as React from "react";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-[7px] px-2.5 text-base/5 tracking-[-0.005em] md:text-[13px]/5 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-fg-primary disabled:pointer-events-none border-[0.5px] border-edge-field bg-surface-field text-fg-primary shadow-field transition-[border-color,box-shadow] outline-none placeholder:text-fg-faint hover:border-edge-checkbox focus-visible:border-edge-checkbox-hover focus-visible:ring-[3px] focus-visible:ring-ring/15 read-only:bg-surface-field-readonly disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/15",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
