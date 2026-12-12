import type { ReactNode } from "react";

export function DemoWindow({ children }: { children: ReactNode }) {
  return (
    <div className="bg-canvas shadow-window overflow-hidden rounded-[8px] text-[13px]/5">
      {children}
    </div>
  );
}
