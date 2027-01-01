import { cn } from "cn";
import * as React from "react";

function ActionBar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="action-bar"
      role="region"
      className={cn(
        "flex w-fit max-w-full min-w-0 items-center gap-4 rounded-[14px] border-[0.5px] border-edge-strong bg-surface-menu p-[5px] pl-3.5 text-[13px]/5 text-fg-primary shadow-menu transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-none starting:translate-y-2 starting:opacity-0",
        className,
      )}
      {...props}
    />
  );
}

function ActionBarLabel({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="action-bar-label"
      className={cn(
        "flex min-w-0 items-center gap-2 font-medium tracking-[-0.005em] whitespace-nowrap",
        className,
      )}
      {...props}
    >
      <span aria-hidden className="bg-status-pending size-1.5 shrink-0 rounded-full" />
      <span className="truncate">{children}</span>
    </div>
  );
}

function ActionBarActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="action-bar-actions"
      className={cn("flex shrink-0 items-center gap-1.5", className)}
      {...props}
    />
  );
}

export { ActionBar, ActionBarActions, ActionBarLabel };
