import { cn } from "cn";

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-[18px] w-fit min-w-[18px] items-center justify-center gap-1 rounded-[4px] border-[0.5px] border-edge-control bg-surface-badge px-[5px] font-mono text-[11px]/3.5 text-fg-tertiary select-none in-data-[slot=tooltip-content]:border-transparent in-data-[slot=tooltip-content]:bg-fg-inverse/15 in-data-[slot=tooltip-content]:text-fg-inverse [&_svg:not([class*='size-'])]:size-3",
        className,
      )}
      {...props}
    />
  );
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  );
}

export { Kbd, KbdGroup };
