import { cn } from "cn";
import { useLayoutEffect, useRef, useState } from "react";

import { PluginLogo } from "~/components/app/plugin-logo";

type StackPlugin = { id: string; icon: string } | null;

const tileSize = 28;
const tileGap = 6;

export function PluginStack({
  plugins,
  className,
}: {
  plugins: StackPlugin[];
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(plugins.length);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      setCapacity(
        Math.max(1, Math.floor((container.clientWidth + tileGap) / (tileSize + tileGap))),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const overflowing = plugins.length > capacity;
  const shown = overflowing ? plugins.slice(0, Math.max(0, capacity - 1)) : plugins;
  const hidden = plugins.length - shown.length;

  return (
    <div ref={containerRef} className={cn("flex min-w-0 items-center gap-1.5", className)}>
      {shown.map((plugin, index) => (
        <PluginLogo key={plugin?.id ?? index} plugin={plugin} className="size-7 rounded-[7px]" />
      ))}
      {overflowing ? (
        <span className="border-edge-tile bg-surface-tile text-fg-secondary shadow-tile flex size-7 shrink-0 items-center justify-center rounded-[7px] border-[0.5px] text-[11px] font-medium tabular-nums">
          +{hidden}
        </span>
      ) : null}
    </div>
  );
}
