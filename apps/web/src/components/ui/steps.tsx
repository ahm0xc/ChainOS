import { cn } from "cn";
import * as React from "react";

function Steps({ className, ...props }: React.ComponentProps<"ol">) {
  return (
    <ol
      data-slot="steps"
      className={cn("flex min-w-0 flex-col gap-4 [counter-reset:step]", className)}
      {...props}
    />
  );
}

function Step({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="step"
      className={cn(
        "relative flex min-w-0 flex-col items-start gap-1.5 pl-8 [counter-increment:step] before:absolute before:top-0 before:left-0 before:flex before:size-5 before:items-center before:justify-center before:rounded-full before:border-[0.5px] before:border-edge-tile before:bg-surface-tile before:text-[11.5px]/none before:font-medium before:text-fg-secondary before:tabular-nums before:content-[counter(step)]",
        className,
      )}
      {...props}
    />
  );
}

function StepTitle({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="step-title"
      className={cn("text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary", className)}
      {...props}
    />
  );
}

function StepDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="step-description"
      className={cn("w-full min-w-0 text-[13px]/5 tracking-[-0.005em] text-fg-tertiary", className)}
      {...props}
    />
  );
}

export { Steps, Step, StepTitle, StepDescription };
