import { CloseIcon as CloseIconPrimitive } from "@solar-icons/react/outline/close";
import { cn } from "cn";
import type * as React from "react";

function CloseIcon({ className, ...props }: React.ComponentProps<typeof CloseIconPrimitive>) {
  return (
    <CloseIconPrimitive
      data-slot="close-icon"
      className={cn(
        "transition-transform duration-200 ease-out-expo motion-reduce:transition-none [@media(hover:hover)]:in-[button:hover]:rotate-90",
        className,
      )}
      {...props}
    />
  );
}

export { CloseIcon };
