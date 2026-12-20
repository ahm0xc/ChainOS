import type { ReactNode } from "react";

import { useInView } from "../hooks/use-in-view.ts";

export function RevealFrame({ className, children }: { className: string; children: ReactNode }) {
  const frameRef = useInView<HTMLDivElement>(0.15);

  return (
    <div ref={frameRef} className={`reveal ${className}`}>
      {children}
    </div>
  );
}
