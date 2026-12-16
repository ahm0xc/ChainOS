import type { ReactNode } from "react";

import { newTabProps } from "../lib/utils.ts";

export function AppLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a href={href} {...newTabProps(href)} className={className}>
      {children}
    </a>
  );
}
