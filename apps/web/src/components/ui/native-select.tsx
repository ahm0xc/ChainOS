import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { cn } from "cn";
import * as React from "react";

type NativeSelectProps = Omit<React.ComponentProps<"select">, "size"> & {
  size?: "sm" | "default";
};

function NativeSelect({ className, size = "default", ...props }: NativeSelectProps) {
  return (
    <div
      className={cn(
        "group/native-select relative w-fit has-[select:disabled]:opacity-50",
        className,
      )}
      data-slot="native-select-wrapper"
      data-size={size}
    >
      <select
        data-slot="native-select"
        data-cuelume-select
        data-size={size}
        className="border-edge-field bg-surface-field text-fg-primary shadow-field selection:bg-primary selection:text-primary-foreground placeholder:text-fg-faint hover:border-edge-checkbox focus-visible:border-edge-checkbox-hover focus-visible:ring-ring/15 aria-invalid:border-destructive aria-invalid:ring-destructive/15 h-8 w-full min-w-0 cursor-pointer appearance-none rounded-[7px] border-[0.5px] pr-8 pl-2.5 text-base/5 tracking-[-0.005em] transition-[border-color,box-shadow] outline-none select-none focus-visible:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed aria-invalid:ring-[3px] data-[size=sm]:h-7 md:text-[13px]/5"
        {...props}
      />
      <AltArrowDownIcon
        className="text-fg-muted pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 select-none"
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  );
}

function NativeSelectOption({ className, ...props }: React.ComponentProps<"option">) {
  return (
    <option
      data-slot="native-select-option"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  );
}

function NativeSelectOptGroup({ className, ...props }: React.ComponentProps<"optgroup">) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn("bg-[Canvas] text-[CanvasText]", className)}
      {...props}
    />
  );
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption };
