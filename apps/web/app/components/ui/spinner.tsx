import { SpinnerIcon } from "@phosphor-icons/react";
import { cn } from "cn";

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <SpinnerIcon
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("size-4 animate-spin text-fg-tertiary", className)}
      {...props}
    />
  );
}

export { Spinner };
