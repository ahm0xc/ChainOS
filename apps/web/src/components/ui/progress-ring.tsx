import { cn } from "cn";
import * as React from "react";

type ProgressRingTone = "default" | "warning" | "destructive" | "muted";

const toneClasses: Record<ProgressRingTone, string> = {
  default: "stroke-primary",
  warning: "stroke-status-pending",
  destructive: "stroke-status-down",
  muted: "stroke-fg-faint",
};

function progressTone(ratio: number): ProgressRingTone {
  if (ratio >= 1) return "destructive";
  if (ratio >= 0.8) return "warning";
  return "default";
}

function ProgressRing({
  value,
  max = 100,
  size = 120,
  thickness = 10,
  tone,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  value: number;
  max?: number;
  size?: number;
  thickness?: number;
  tone?: ProgressRingTone;
  children?: React.ReactNode;
}) {
  const ratio = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0;
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <div
      data-slot="progress-ring"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
      {...props}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={thickness}
          className="stroke-surface-segment-track"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          className={cn(
            "transition-[stroke-dashoffset] duration-700 ease-out-expo motion-reduce:transition-none",
            toneClasses[tone ?? progressTone(ratio)],
            ratio === 0 && "opacity-0",
          )}
        />
      </svg>
      {children && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          {children}
        </div>
      )}
    </div>
  );
}

export { ProgressRing, progressTone };
export type { ProgressRingTone };
